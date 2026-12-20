import { describe, expect, it } from 'vitest';
import { Agent, defineTool } from '../../../../src/index.js';
import { conversationRedaction } from '../../../../src/doors/security.js';
import { mock } from '../../../../src/llm-providers.js';
import { assessAnswer, recordRun } from '../../../../src/observe.js';

const activity = 'I checked CPU three times and all three calls timed out.';
const absence = 'There was no CPU data in this window.';
const input = { message: 'Was CPU data available?' };

describe.each(['classic', 'dynamic', 'dynamic-grouped'] as const)(
  'STAND operational assertions (%s)',
  (reactMode) => {
    it.each([
      [activity, 'activity', 'reported checks'],
      [absence, 'absence', 'data was absent'],
    ] as const)('holds the draft %s and reports a gap on replay', async (draft, kind, words) => {
      const agent = Agent.create({
        provider: mock({ chunkDelayMs: 0, replies: [draft] }),
        model: 'mock',
        reactMode,
      }).build();
      const trace = recordRun(agent);
      const tokens: string[] = [];
      const ends: string[] = [];
      const final: string[] = [];
      const sequence: string[] = [];
      agent.on('agentfootprint.answer.assessed', ({ payload }) => sequence.push(payload.standing));
      agent.on('agentfootprint.stream.token', ({ payload }) => {
        sequence.push('token');
        tokens.push(payload.content);
      });
      agent.on('agentfootprint.stream.llm_end', ({ payload }) => ends.push(payload.content));
      agent.on('agentfootprint.agent.turn_end', ({ payload }) => final.push(payload.finalContent));
      try {
        const answer = await agent.run(input);
        expect(answer).not.toContain(draft);
        expect(answer).toContain('Human judgment');
        expect(answer).toContain(words);
        expect(sequence).toEqual(['not-sure', 'token']);
        expect(tokens).toEqual([answer]);
        expect(ends).toEqual(['']);
        expect(final).toEqual(tokens);
        expect(agent.checkpoint()?.history.at(-1)?.content).toBe(answer);
        const live = await agent.assessment();
        expect(live).toMatchObject({
          standing: 'not-sure',
          reasons: [
            {
              reason: 'check-unreachable',
              witness: [{ key: 'answerExecutionClaims', path: '/operational/' + kind }],
            },
          ],
        });
        expect(assessAnswer(trace.toRecording()).reasons).toEqual(live?.reasons);
      } finally {
        trace.stop();
      }
    });

    it.each([activity, absence])(
      'a lexical pass cannot validate %s with no operations',
      async (draft) => {
        const agent = Agent.create({
          provider: mock({ chunkDelayMs: 0, replies: [draft] }),
          model: 'mock',
          reactMode,
          answerLayer: { standingLine: false },
        })
          .namesAndNumbersFromEvidence({ posture: 'guard' })
          .build();
        const checks: string[] = [];
        const tokens: string[] = [];
        agent.on('agentfootprint.agent.evidence_checked', ({ payload }) =>
          checks.push(payload.action),
        );
        agent.on('agentfootprint.stream.token', ({ payload }) => tokens.push(payload.content));
        const answer = await agent.run(input);
        expect(checks).toEqual(['flagged']);
        expect(answer).not.toContain(draft);
        expect(answer).toContain('Human judgment');
        expect(tokens).toEqual([answer]);
        expect((await agent.assessment())?.standing).toBe('not-sure');
      },
    );
    it('an unrelated successful tool cannot authorize absence or execution counts', async () => {
      const draft = activity + ' ' + absence;
      const agent = Agent.create({
        provider: mock({
          chunkDelayMs: 0,
          replies: [{ toolCalls: [{ id: 'one', name: 'other', args: {} }] }, draft],
        }),
        model: 'mock',
        reactMode,
      })
        .tool(
          defineTool({
            name: 'other',
            description: 'Read something unrelated.',
            inputSchema: { type: 'object', properties: {} },
            execute: () => 'Success',
          }),
        )
        .build();
      const answer = await agent.run(input);
      expect(answer).not.toContain(draft);
      expect(answer).toContain('reported checks');
      expect(answer).toContain('data was absent');
    });
    it.each([
      'No action is needed.',
      'No data file is attached.',
      'I checked the arithmetic in your question.',
      'The example says “I checked CPU three times.”',
      'If there was no data, what would you do?',
      'I did not check CPU.',
    ])('keeps ordinary prose and explicit limits %s', async (text) => {
      const agent = Agent.create({
        provider: mock({ chunkDelayMs: 0, replies: [text] }),
        model: 'mock',
        reactMode,
      }).build();
      expect(await agent.run(input)).toBe(text);
    });
    it.each([true, false])(
      'retains no model attribution for a framework reply, redacted=%s',
      async (redacted) => {
        const agent = Agent.create({
          provider: mock({ chunkDelayMs: 0, replies: [activity] }),
          model: 'mock',
          reactMode,
          hostEndedTurns: true,
          ...(redacted && { redact: conversationRedaction() }),
        }).build();
        const trace = recordRun(agent);
        try {
          const answer = await agent.run(input);
          expect(answer).toContain('Human judgment');
          expect(answer).not.toContain(activity);
          expect(agent.checkpoint()?.history.at(-1)).toEqual({
            role: 'assistant',
            content: answer,
          });
          if (redacted) expect(JSON.stringify(trace.toRecording())).not.toContain(activity);
        } finally {
          trace.stop();
        }
      },
    );
    it('keeps the explicit opt-out', async () => {
      const agent = Agent.create({
        provider: mock({ chunkDelayMs: 0, replies: [activity] }),
        model: 'mock',
        reactMode,
      })
        .answerLayer(false)
        .build();
      expect(await agent.run(input)).toBe(activity);
    });
    it('does not rewrite checked JSON as prose', async () => {
      const text = JSON.stringify({ quote: activity });
      const agent = Agent.create({
        provider: mock({ chunkDelayMs: 0, replies: [text] }),
        model: 'mock',
        reactMode,
      })
        .outputSchema({ parse: (raw: unknown) => raw })
        .build();
      expect(await agent.run(input)).toBe(text);
    });
  },
);
