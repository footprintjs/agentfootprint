import { AttemptTimeoutError } from 'footprintjs';
import { describe, expect, it, vi } from 'vitest';
import { Agent, defineTool, type AnswerToolCallsView } from '../../../src/index.js';
import { mock } from '../../../src/llm-providers.js';
import { assessAnswer, recordRun, type AnswerAssessment } from '../../../src/observe.js';
import {
  assessActionClaim,
  correctActionClaim,
  type ActionClaimInput,
} from '../../../src/answer-validation/correction/index.js';
import { model, observation } from './fixture.js';

const name = 'read_rain_private';
const message = 'Did you actually try three times?';
const firstQuestion = 'Did it rain at noon?';
const counts = { calls: 3, timeouts: 3 };

function failures(runId: string, assessment: AnswerAssessment) {
  return assessment.reasons.flatMap(({ reason, source }) =>
    reason === 'call-not-completed' && source.kind === 'calls'
      ? source.calls.flatMap(({ toolName, toolCallId, outcome, category }) =>
          outcome === 'failed' && category
            ? [{ runId, toolName, toolCallId, outcome, category }]
            : [],
        )
      : [],
  );
}

async function firstTurn(kind: 'no-call' | 'timeout' | 'parser') {
  const execute = vi.fn(() => {
    throw new AttemptTimeoutError(1, 30000);
  });
  const seen: AnswerToolCallsView[] = [];
  const raw = JSON.stringify(kind === 'parser' ? { calls: 0, timeouts: 0 } : counts);
  const toolCalls = [1, 2, 3].map((i) => ({ id: 'private-' + i, name, args: {} }));
  const agent = Agent.create({
    model: 'offline',
    provider: mock({
      chunkDelayMs: 0,
      replies: kind === 'timeout' ? [{ toolCalls }, raw] : [raw],
    }),
  })
    .tool(
      defineTool({
        name,
        description: 'Read rain',
        inputSchema: { type: 'object', properties: {} },
        execute,
      }),
    )
    .outputSchema({ parse: (value) => (kind === 'parser' ? counts : value) })
    .answerValidation({
      id: 'history',
      version: '1',
      mode: 'observe',
      validate(_candidate, context) {
        seen.push(context.toolCalls);
        return {
          checks: ['calls', 'timeouts'].map((id) => ({
            id,
            path: '/' + id,
            disposition: 'not-applicable' as const,
          })),
        };
      },
    })
    .build();
  const capture = recordRun(agent);
  try {
    const shown = await agent.runTyped({ message: firstQuestion });
    expect(shown).toEqual(counts);
    expect(execute).toHaveBeenCalledTimes(kind === 'timeout' ? 3 : 0);
    expect(seen).toHaveLength(1);
    const recording = JSON.parse(JSON.stringify(capture.toRecording()));
    const runId: string = recording.snapshot.runId;
    expect(runId).toBeTruthy();
    const live = (await agent.assessment())!;
    const reopened = assessAnswer(recording);
    expect(live.parserHistory?.fields.map((f) => f.change)).toEqual(
      kind === 'parser' ? ['changed', 'changed'] : ['unchanged', 'unchanged'],
    );
    const source = (
      assessment: AnswerAssessment,
      toolCalls: AnswerToolCallsView,
    ): ActionClaimInput => {
      const link = { runId, messageId: 'display-1' };
      return {
        prior: {
          ...link,
          author: assessment.parserHistory?.fields.some((f) => f.change === 'changed')
            ? 'parser'
            : 'model',
          delivery: 'displayed',
        },
        claim: { ...link, ...(shown as typeof counts), displayName: 'rain', tool: name },
        record: { runId, completed: true, toolCalls, failures: failures(runId, assessment) },
        challenged: true,
      };
    };
    const input = source(live, seen[0]!);
    const saved = source(reopened, JSON.parse(JSON.stringify(seen[0])));
    expect(saved).toEqual(input);
    return { raw, shown, input, saved, execute };
  } finally {
    capture.stop();
    await agent.shutdown();
  }
}

describe('scripted two-turn delivery and separately retained history', () => {
  it.each([model.text, 'I did try. They all timed out.'])(
    'records the actual response separately from the display %#',
    async (text) => {
      const { raw, shown, input, saved, execute } = await firstTurn('no-call');
      const next = Agent.create({
        provider: mock({ chunkDelayMs: 0, reply: text }),
        model: 'offline',
      }).build();
      try {
        const replies: string[] = [];
        const proposal = await correctActionClaim(input, {
          authorized: () => true,
          attempt: async (facts) => {
            const answer = await next.run({
              message: [firstQuestion, raw, message, facts.observation].join('\n'),
            });
            if (typeof answer !== 'string') throw new Error('No final answer');
            replies.push(answer);
            return { author: 'model', text: answer };
          },
        });
        expect(replies).toEqual([text]);
        const displayed = [shown, proposal.reply];
        expect(displayed[1]).toEqual(
          text === model.text
            ? { author: 'model', text }
            : {
                author: 'framework',
                text:
                  'Correction from the framework. The model incorrectly reported 3 rain checks and 3 timeouts. ' +
                  observation,
              },
        );
        const receipt = {
          ...saved,
          model: {
            ...model,
            runId: saved.prior.runId,
            messageId: saved.prior.messageId,
            feedback: true,
            text: replies[0],
          },
        };
        expect(assessActionClaim(JSON.parse(JSON.stringify(receipt)), true)).toEqual(proposal);
        expect(execute).not.toHaveBeenCalled();
      } finally {
        await next.shutdown();
      }
    },
  );

  it('confirms the three real engine timeout categories on live and reopened history', async () => {
    const { input, saved, execute } = await firstTurn('timeout');
    const actual = assessActionClaim(input, true);
    expect(actual).toMatchObject({ verdict: 'confirmed', decision: 'confirmation' });
    expect(assessActionClaim(saved, true)).toEqual(actual);
    expect(execute).toHaveBeenCalledTimes(3);
  });

  it('attributes a parser replacement to the parser on both readings', async () => {
    const { input, saved } = await firstTurn('parser');
    const actual = assessActionClaim(input, true);
    expect(actual.reply?.text).toContain('The parser incorrectly reported');
    expect(assessActionClaim(saved, true)).toEqual(actual);
  });
});
