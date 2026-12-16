import { expect, it } from 'vitest';
import { Agent } from '../src/core/Agent.js';
import { isPaused, pauseHere } from '../src/core/pause.js';
import { defineTool } from '../src/tools/tools.js';
import { MockProvider } from '../src/adapters/llm/MockProvider.js';
import { defineInstruction } from '../src/injection-engine.js';

const whole = 'dynamic-whole-pass';
type Mode = 'dynamic' | 'dynamic-grouped' | typeof whole;
const call = (id: string) => ({ toolCalls: [{ id, name: 'lookup', args: { key: id } }] });
function setup(mode: Mode = whole, pause = false, fresh = false) {
  const entries: string[] = [];
  const requests: unknown[] = [];
  const provider = new MockProvider({
    respond(req) {
      requests.push(JSON.parse(JSON.stringify(req)));
      if (fresh || requests.length > 2) return 'Done.';
      return call(requests.length === 1 ? 'one' : 'two');
    },
  });
  const agent = Agent.create({ provider, model: 'mock', reactMode: mode })
    .instruction(
      defineInstruction({ id: 'sticky', prompt: 'Stay', activeWhen: (ctx) => ctx.iteration < 3 }),
    )
    .instruction(
      defineInstruction({
        id: 'first-only',
        prompt: 'First',
        activeWhen: (ctx) => ctx.iteration === 1,
      }),
    )
    .instruction(
      defineInstruction({
        id: 'second-only',
        prompt: 'Second',
        activeWhen: (ctx) => ctx.iteration === 2,
      }),
    )
    .tool(
      defineTool({
        name: 'lookup',
        description: 'Look up one value',
        inputSchema: { type: 'object', properties: { key: { type: 'string' } } },
        execute: ({ key }: { key: string }) => {
          entries.push(key);
          return pause && key === 'two' ? pauseHere({ question: 'Continue?' }) : key;
        },
      }),
    )
    .build();
  return { agent, entries, requests };
}

function delta(agent: Agent) {
  const visits = Object.entries(agent.getSnapshot()?.subflowResults ?? {});
  return visits
    .filter(([key]) => key.includes('sf-injection-engine#'))
    .map(([, row]) => {
      const history = (
        row as {
          treeContext: {
            history: { stageId: string; overwrite?: { slotDelta?: { systemPrompt: unknown } } }[];
          };
        }
      ).treeContext.history;
      return history.find((h) => h.stageId?.endsWith('delta'))?.overwrite?.slotDelta?.systemPrompt;
    });
}

it('runs one visit per model call and one root Final, retaining exact request bodies and replacing cleared buckets', async () => {
  const baseline = setup('dynamic');
  const grouped = setup('dynamic-grouped');
  const { agent, entries, requests } = setup();
  try {
    for (const target of [baseline.agent, grouped.agent, agent])
      expect(await target.run({ message: 'Find both.' })).toBe('Done.');
    expect(entries).toEqual(['one', 'two']);
    expect(requests).toEqual(baseline.requests);
    expect(requests).toEqual(grouped.requests);
    const keys = Object.keys(agent.getSnapshot()?.subflowResults ?? {});
    expect(keys.filter((k) => k.startsWith('sf-react-pass#'))).toHaveLength(3);
    expect(keys.filter((k) => k.startsWith('sf-react-pass/sf-llm-call#'))).toHaveLength(3);
    expect(keys.filter((k) => k.startsWith('final#'))).toHaveLength(1);
    expect(delta(agent)[1]).toEqual({
      added: ['second-only'],
      removed: ['first-only'],
      kept: ['sticky'],
    });
    expect(delta(agent)[2]).toEqual({ added: [], removed: ['sticky', 'second-only'], kept: [] });
    expect(delta(grouped.agent)[1]).toMatchObject({ removed: [], kept: [] });
    for (const old of [baseline.agent, grouped.agent]) {
      expect(old.getSnapshot()?.sharedState).not.toHaveProperty('passMode');
      expect(old.getSnapshot()?.sharedState).not.toHaveProperty('passSlots');
    }
  } finally {
    await agent.shutdown();
    await baseline.agent.shutdown();
    await grouped.agent.shutdown();
  }
});

it.each([true, false])(
  'continues a second-pass approval exactly once, fresh executor %s',
  async (fresh) => {
    const current = setup(whole, true);
    const next = fresh ? setup(whole, false, true) : current;
    try {
      const paused = await current.agent.run({ message: 'Find both.' });
      if (!isPaused(paused)) throw new Error('Expected pause');
      expect(current.entries).toEqual(['one', 'two']);
      const restored = JSON.parse(JSON.stringify(paused.checkpoint));
      expect(restored.subflowPath).toEqual(['sf-react-pass']);
      expect(current.agent.checkpoint()?.lastCompletedIteration).toBe(2);
      expect(await next.agent.resume(restored, 'two')).toBe('Done.');
      expect(next.entries).toEqual(fresh ? [] : ['one', 'two']);
      expect(next.requests).toHaveLength(fresh ? 1 : 3);
      expect(delta(next.agent).at(-1)).toEqual({
        added: [],
        removed: ['sticky', 'second-only'],
        kept: [],
      });
    } finally {
      await current.agent.shutdown();
      if (fresh) await next.agent.shutdown();
    }
  },
);

it('refuses inconsistent mode, mount, identity or continuation before dispatch', async () => {
  const current = setup(whole, true);
  const next = setup(whole, false, true);
  const old = setup('dynamic', true);
  try {
    const paused = await current.agent.run({ message: 'Find both.' });
    if (!isPaused(paused)) throw new Error('Expected pause');
    const original = paused.checkpoint;
    for (const malformed of [null, [], new Date(0)]) {
      const cp = JSON.parse(JSON.stringify(original));
      cp.sharedState = malformed;
      await expect(next.agent.resume(cp, 'two')).rejects.toThrow(
        'Invalid checkpoint: sharedState must be a plain object.',
      );
    }
    let reads = 0;
    const accessor = Object.defineProperty({ ...original }, 'sharedState', {
      get: () => ++reads,
    });
    await expect(next.agent.resume(accessor, 'two')).rejects.toMatchObject({
      code: 'ERR_RESUME_CHECKPOINT',
      reason: 'invalid-domain',
    });
    expect(reads).toBe(0);
    await expect(old.agent.resume(original, 'two')).rejects.toThrow(/mode|pass path/i);
    expect(old.requests).toEqual([]);
    const legacy = await old.agent.run({ message: 'Find both.' });
    if (!isPaused(legacy)) throw new Error('Expected legacy pause');
    await expect(next.agent.resume(legacy.checkpoint, 'two')).rejects.toThrow(/mode|pass path/i);
    for (const change of [
      (cp) => delete cp.sharedState.passMode,
      (cp) => delete cp.subflowStates['sf-react-pass'].passMode,
      (cp) => cp.subflowPath.push('sf-react-pass'),
      (cp) => cp.subflowPath.unshift('wrong'),
      (cp) => cp.subflowPath.push('wrong'),
      (cp) => (cp.pausedStageId = 'tool-calls'),
      (cp) => (cp.pausedExecution.runtimeStageId = 'tool-calls#1'),
      (cp) => (cp.subflowStates['sf-react-pass'].passDisposition = 'final'),
      (cp) => (cp.subflowStates['sf-react-pass'].runSessionId = 'other'),
      (cp) => (cp.subflowStates['sf-react-pass'].runIdentity.conversationId = 'other'),
      (cp) => (cp.subflowStates['sf-react-pass'].beforePass_iteration = 50),
    ] as ((cp: ReturnType<typeof JSON.parse>) => unknown)[]) {
      const cp = JSON.parse(JSON.stringify(original));
      change(cp);
      await expect(next.agent.resume(cp, 'two')).rejects.toThrow();
    }
    expect(next.entries).toEqual([]);
    expect(next.requests).toEqual([]);
  } finally {
    await current.agent.shutdown();
    await next.agent.shutdown();
    await old.agent.shutdown();
  }
});

it('persists the mode on a completed conversation and refuses both directions of mismatch', async () => {
  const current = setup();
  const old = setup('dynamic-grouped');
  try {
    await current.agent.run({ message: 'Find both.' });
    await old.agent.run({ message: 'Find both.' });
    const cp = JSON.parse(JSON.stringify(current.agent.checkpoint()));
    expect(cp.passMode).toBe(whole);
    const legacy = old.agent.checkpoint()!;
    expect(legacy).not.toHaveProperty('passMode');
    await expect(current.agent.run({ message: 'Again', continueFrom: legacy })).rejects.toThrow(
      /mode/i,
    );
    await expect(old.agent.run({ message: 'Again', continueFrom: cp })).rejects.toThrow(/mode/i);
    expect(current.requests).toHaveLength(3);
    expect(old.requests).toHaveLength(3);
    expect(await current.agent.run({ message: 'Again', continueFrom: cp })).toBe('Done.');
  } finally {
    await current.agent.shutdown();
    await old.agent.shutdown();
  }
});

it('opens only a scoped selection in the runnable pass example', async () => {
  const { run } = await import('../examples/features/151-pass-index.js');
  expect(await run('What is left?')).toEqual({
    scope: 'partial',
    visits: 2,
    epoch: 2,
    revoked: 'unavailable',
  });
});
