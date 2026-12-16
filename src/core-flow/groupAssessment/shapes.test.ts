import { describe, expect, it } from 'vitest';
import { MockProvider } from '../../adapters/llm/MockProvider.js';
import { Agent } from '../../core/Agent.js';
import { LLMCall } from '../../core/LLMCall.js';
import { absent } from '../../semantics/coverage/absent.js';
import { defineTool } from '../../tools/tools.js';
import { Conditional } from '../Conditional.js';
import { Loop } from '../Loop.js';
import { Parallel } from '../Parallel.js';

function reader(hidden = false, unchecked = true) {
  let reads = 0;
  return Agent.create({
    model: 'mock',
    provider: new MockProvider({
      replies: [
        { toolCalls: [{ id: 'id', name: 'lookup', args: {} }] },
        'missing',
        { toolCalls: [{ id: 'id2', name: 'lookup', args: {} }] },
        'later',
      ],
    }),
    ...(hidden && { redact: { keys: ['answerAssessment'] } }),
  })
    .tool(
      defineTool({
        name: 'lookup',
        description: 'look up',
        execute: () =>
          reads++ && unchecked ? 'later' : absent({ what: 'source', checked: ['index'] }),
      }),
    )
    .answerLayer({ standingLine: false })
    .build();
}

function plain() {
  return LLMCall.create({
    model: 'mock',
    provider: new MockProvider({ reply: 'unassessed' }),
  }).build();
}

async function run(flow: Loop | Conditional | Parallel, answer: string) {
  const summaries: unknown[] = [];
  const off = flow.on('agentfootprint.composition.exit', ({ payload }) =>
    summaries.push(payload.groupAssessment),
  );
  try {
    expect(await flow.run('question')).toEqual(answer);
  } finally {
    off();
  }
  return summaries;
}

const assessed = { standing: 'not-sure', coverage: 'complete' };
const missing = { standing: 'not-assessed', coverage: 'incomplete' };

describe('direct composition assessment', () => {
  it('includes only the selected branch', async () => {
    const flow = Conditional.create({ groupAssessment: true })
      .when('yes', () => true, reader())
      .otherwise('no', plain())
      .build();
    expect(await run(flow, 'missing')).toEqual([assessed]);
  });
  it('retains the earlier doubt when a later body completes', async () => {
    const flow = Loop.create({ groupAssessment: true }).repeat(reader()).times(2).build();
    expect(await run(flow, 'later')).toEqual([{ ...assessed, coverage: 'incomplete' }]);
  });
  it('checks each iteration at its own physical mount', async () => {
    const flow = Loop.create({ groupAssessment: true })
      .repeat(reader(false, false))
      .times(2)
      .build();
    expect(await run(flow, 'later')).toEqual([assessed]);
  });
  it('keeps a redacted member unavailable', async () => {
    const flow = Loop.create({ groupAssessment: true }).repeat(reader(true)).times(1).build();
    expect(await run(flow, 'missing')).toEqual([missing]);
  });
  it('joins two direct parallel terminals under the right mounts', async () => {
    const flow = Parallel.create({ groupAssessment: true })
      .branch('one', reader())
      .branch('two', reader())
      .mergeWithFn(() => 'joined')
      .build();
    expect(await run(flow, 'joined')).toEqual([assessed]);
  });
  it('keeps uncovered members distinct from assessed doubts', async () => {
    const flow = Parallel.create({ groupAssessment: true })
      .branch('one', reader())
      .branch('two', plain())
      .mergeWithFn(() => 'joined')
      .build();
    expect(await run(flow, 'joined')).toEqual([{ ...assessed, coverage: 'incomplete' }]);
  });
  it('does not enroll by default', async () => {
    expect(await run(Loop.create().repeat(reader()).times(1).build(), 'missing')).toEqual([
      undefined,
    ]);
  });
});
