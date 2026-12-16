import { describe, expect, it, vi } from 'vitest';
import { Agent, allow, defineTool, deny, type Tool } from '../../../index.js';
import { mock } from '../../../llm-providers.js';
import { assessAnswer, recordRun } from '../../../observe.js';
import type { CallOccurrenceKey } from '../../../lib/callOccurrence.js';

const call = (id: string, name = 'lookup') => ({
  toolCalls: [{ id, name, args: { item: 'private' } }],
});
const failed = { status: 'failure', effects: [], content: 'Unavailable.' };
const outcome = 'call-not-completed';

async function replay(mode = 'retry') {
  let original: CallOccurrenceKey | undefined;
  const identify: NonNullable<Tool['retryIdentity']> = vi.fn(
    ({ callOccurrenceKey }: Parameters<NonNullable<Tool['retryIdentity']>>[0]) => {
      if (!original) {
        original = callOccurrenceKey;
        return { proposal: 'first-request' };
      }
      if (mode === 'throws') throw new Error('missing proof');
      return {
        proposal: mode === 'different' ? 'other-request' : 'first-request',
        ...(mode !== 'unlinked' && { retries: original }),
      };
    },
  );
  let n = 0;
  const tool = (name: string) =>
    defineTool({
      name,
      description: 'Lookup',
      inputSchema: { type: 'object', properties: { item: { type: 'string' } } },
      retryIdentity: identify,
      execute: () => {
        if (++n === 1) {
          if (mode === 'threw') throw new Error('service unavailable');
          return failed;
        }
        return 'done';
      },
    });
  const builder = Agent.create({
    provider: mock({
      replies: [
        call('first'),
        call('second', mode === 'other-tool' ? 'different' : 'lookup'),
        { content: 'answer' },
      ],
      chunkDelayMs: 0,
    }),
    model: 'mock',
    ...(mode === 'whole-pass' && { reactMode: 'dynamic-whole-pass' as const }),
    ...(mode === 'redacted' && {
      redact: { fields: { history: ['1.toolCalls.0.args.item', '3.toolCalls.0.args.item'] } },
    }),
  })
    .answerLayer({ standingLine: true })
    .tool(tool('lookup'))
    .tool(tool('different'));
  if (mode === 'denied')
    builder.toolMiddleware({
      name: 'deny',
      onToolCall: () => (n === 1 ? deny('not permitted') : allow()),
    });
  const agent = builder.build();
  const recorder = recordRun(agent);
  try {
    await agent.run({ message: 'Check' });
    const recording = JSON.parse(JSON.stringify(recorder.toRecording()));
    const assessment = assessAnswer(recording);
    expect(await agent.assessment()).toEqual(assessment);
    return {
      recording,
      assessment,
      identify,
      entries: recording.snapshot.sharedState.enteredToolCalls,
    };
  } finally {
    recorder.stop();
  }
}

describe('explicit recovery at native entry', () => {
  it.each(['retry', 'threw', 'redacted', 'whole-pass'])(
    'admits only the exact successful retry (%s)',
    async (mode) => {
      const { assessment, entries } = await replay(mode);
      expect(entries[1].retries).toEqual(entries[0].callOccurrenceKey);
      expect(assessment.reasons.map((row) => row.reason)).not.toContain(outcome);
      expect(JSON.stringify(entries)).not.toContain('first-request');
    },
  );
  it.each(['different', 'other-tool', 'unlinked', 'throws', 'denied'])(
    'keeps the failure on %s',
    async (mode) => {
      const { assessment, entries, identify } = await replay(mode);
      expect(assessment.reasons.map((row) => row.reason)).toContain(outcome);
      expect(entries[1]?.retries).toBeUndefined();
      if (mode === 'denied') expect(identify).toHaveBeenCalledTimes(1);
    },
  );
  it.each([
    'withheld',
    'rewritten',
    'partial',
    'different',
    'reordered',
    'missing',
    'incomplete',
    'duplicate',
    'stale',
  ])('rechecks saved evidence on %s', async (mode) => {
    const { recording, entries } = await replay();
    const state = recording.snapshot.sharedState;
    const later = state.settledToolCalls[1];
    if (mode === 'partial') later.reportedStatus = 'partial';
    if (mode === 'withheld' || mode === 'rewritten') later.delivery = mode;
    if (mode === 'different') entries[1].retryProposal = '0'.repeat(64);
    if (mode === 'missing') delete entries[1].retries;
    if (mode === 'reordered') entries.reverse();
    if (mode === 'incomplete') state.enteredToolCallsComplete = false;
    if (mode === 'duplicate') entries.push(entries[0]);
    if (mode === 'stale') entries[1].retries = entries[1].callOccurrenceKey;
    expect(assessAnswer(recording).reasons.map((row) => row.reason)).toContain(outcome);
  });
});

it('stops before dispatch if the identity callback cancels the turn', async () => {
  const controller = new AbortController();
  const execute = vi.fn(() => 'done');
  const agent = Agent.create({ provider: mock({ replies: [call('one'), 'done'] }), model: 'mock' })
    .tool(
      defineTool({
        name: 'lookup',
        description: 'Check',
        inputSchema: { type: 'object', properties: { item: { type: 'string' } } },
        execute,
        retryIdentity() {
          controller.abort();
          return { proposal: 'request' };
        },
      }),
    )
    .answerLayer({ standingLine: false })
    .build();
  try {
    await expect(agent.run({ message: 'Check' }, { signal: controller.signal })).rejects.toThrow();
    expect(controller.signal.aborted).toBe(true);
    expect(execute).not.toHaveBeenCalled();
  } finally {
    await agent.shutdown();
  }
});
