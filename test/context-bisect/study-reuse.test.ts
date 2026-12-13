import { describe, expect, it, vi } from 'vitest';
import {
  createAblationStudy,
  rerunWithoutSources,
  runAblationProbe,
  type AblationSpec,
  type ContextBugReport,
  type StudyScope,
} from '../../src/doors/observe.js';
import { mockEmbedder } from '../../src/doors/memory.js';

const scope = (): StudyScope => ({
  scenario: 'case',
  authorization: 'local',
  request: 'capture',
  adapter: 'offline',
  model: 'a',
  settings: 'one',
  generation: 'v1',
});
const memory = (...ids: string[]): AblationSpec => ({ kind: 'memory', excludeMemoryIds: ids });
const x = memory('x'),
  y = memory('y');
const rep = { seed: 0 };
const comparison = { specs: [x], reference: 'keep', answerChanged: 'exact' as const };
const report: ContextBugReport = {
  suspects: [],
  step: 'step',
  stepName: 'Step',
  triggerSource: 'explicit',
  mode: 'correlational',
  honestyFlags: [],
  sliceStats: {
    nodes: 1,
    dataEdges: 0,
    controlEdges: 0,
    weightedEdges: 0,
    incompleteNodes: 0,
    maxDepth: 1,
    maxNodes: 1,
  },
};

describe('opt-in study reuse', () => {
  it.each(['text', 'outcome'] as const)(
    'requires two samples per side before %s admission',
    async (mode) => {
      const beforeRun = vi.fn(async () => true);
      const runner = vi.fn(async () => ({ output: 'keep', outcome: 'keep' }));
      const study =
        mode === 'text'
          ? createAblationStudy({ mode, scope, beforeRun, runner })
          : createAblationStudy({ mode, scope, beforeRun, runner, codes: ['keep'] });

      await expect(study.compare({ ...comparison, samples: 1 })).rejects.toThrow(/at least 2/);
      expect(study.counts()).toEqual({ logicalRequests: 0, executions: 0, cacheHits: 0 });
      expect(beforeRun).not.toHaveBeenCalled();
      expect(runner).not.toHaveBeenCalled();

      const [minimum] = await study.compare({ ...comparison, samples: 2 });
      expect(minimum).toMatchObject({ baseline: { samples: 2 }, removal: { samples: 2 } });
      expect(beforeRun).toHaveBeenCalledTimes(4);
      expect(runner).toHaveBeenCalledTimes(4);
      await expect(study.compare({ ...comparison, samples: 1 })).rejects.toThrow(/at least 2/);
      expect(study.counts()).toEqual({ logicalRequests: 4, executions: 4, cacheHits: 0 });
    },
  );

  it('shares an unchanged probe, checked reruns and rescoring without resampling or dropping cost', async () => {
    const calls: number[] = [];
    const study = createAblationStudy({
      scope,
      mode: 'text',
      runner: async (specs, { seed }) => {
        calls.push(seed);
        return { output: specs.length ? 'changed' : 'keep', cost: { tokens: seed + 1 } };
      },
    });
    const embedder = mockEmbedder();
    const changed = (a: string, b: string) => a !== b;
    const control = await runAblationProbe(
      {
        embedder,
        rerun: { runner: study.runner, originalOutput: 'keep', outcomeChanged: changed },
      },
      [],
    );
    const result = await rerunWithoutSources({
      report,
      ignore: [x],
      runner: study.runner,
      originalAnswer: 'keep',
      checkBaseline: true,
      embedder,
      answerChanged: changed,
    });
    expect(control.cost?.tokens).toEqual({ min: 1, median: 2, max: 3 });
    expect(result.baseline?.cost).toEqual(control.cost);
    expect(result.answers).toEqual(['changed', 'changed', 'changed']);
    expect((await study.compare(comparison))[0].verdict).toBe('confirmed');
    expect(calls).toEqual([0, 1, 2, 0, 1, 2]);
    expect(study.counts()).toEqual({ logicalRequests: 15, executions: 6, cacheHits: 9 });
  });

  it('respects kinds, identifier boundaries, sequence and repetition', async () => {
    const runner = vi.fn(async () => 'ok');
    const study = createAblationStudy({ mode: 'text', scope, runner });
    for (const specs of [
      [x, y],
      [y, x],
      [memory('x', 'y')],
      [memory('y', 'x')],
      [memory('x|y')],
      [{ kind: 'tool' as const, ignoredTools: ['x', 'y'] }],
      [x, x],
      [x],
      [{ kind: 'arg' as const, source: 'x', note: 'a' }],
      [{ kind: 'arg' as const, source: 'x', note: 'b' }],
    ]) {
      await study.runner(specs, rep);
      await study.runner(structuredClone(specs), rep);
    }
    await study.runner([x], { seed: 1 });
    expect(study.counts()).toEqual({ logicalRequests: 21, executions: 11, cacheHits: 10 });
    expect(runner).toHaveBeenCalledTimes(11);
  });

  it('coalesces concurrent calls but never shares a baseline between studies', async () => {
    const runner = vi.fn(async () => 'keep');
    const beforeRun = vi.fn(async () => true);
    const make = () => createAblationStudy({ mode: 'text', scope, runner, beforeRun });
    const a = make(),
      b = make();
    await Promise.all([a.compare(comparison), a.compare(comparison), b.compare(comparison)]);
    expect(a.counts()).toEqual({ logicalRequests: 12, executions: 6, cacheHits: 6 });
    expect(b.counts()).toEqual({ logicalRequests: 6, executions: 6, cacheHits: 0 });
    expect(runner).toHaveBeenCalledTimes(12);
    expect(beforeRun).toHaveBeenCalledTimes(12);
  });

  it('fresh bypasses even a warm cache, clear starts independent observations', async () => {
    let version = 'a';
    const study = createAblationStudy({
      mode: 'text',
      scope,
      runner: async (specs) => (specs.length ? version : 'keep'),
    });
    await study.compare(comparison);
    version = 'keep';
    expect((await study.compare({ ...comparison, fresh: true }))[0].verdict).toBe('not-confirmed');
    expect((await study.compare(comparison))[0].verdict).toBe('confirmed');
    study.clear();
    expect((await study.compare(comparison))[0].verdict).toBe('not-confirmed');
    expect(study.counts()).toEqual({ logicalRequests: 24, executions: 18, cacheHits: 6 });
  });

  it('never lets an older in-flight entry displace its replacement or span a clear', async () => {
    let release!: (v: string) => void, started!: () => void;
    const entered = new Promise<void>((resolve) => {
      started = resolve;
    });
    const first = new Promise<string>((resolve) => {
      release = resolve;
    });
    const runner = vi
      .fn(async () => 'new')
      .mockImplementationOnce(async () => {
        started();
        return first;
      });
    const study = createAblationStudy({ mode: 'text', scope, runner });
    const old = study.compare(comparison);
    await entered;
    study.clear();
    expect(await study.runner([], rep)).toBe('new');
    release('old');
    await expect(old).rejects.toThrow(/cleared/);
    expect(await study.runner([], rep)).toBe('new');
    expect(runner).toHaveBeenCalledTimes(2);
  });

  it('queues only the admission decisions for distinct misses sharing one remaining slot', async () => {
    const used: number[] = [];
    const study = createAblationStudy({
      mode: 'text',
      scope,
      runner: async () => 'ok',
      beforeRun: async ({ runsUsed }) => {
        used.push(runsUsed);
        return runsUsed < 1;
      },
    });
    const both = await Promise.allSettled([study.runner([x], rep), study.runner([y], rep)]);
    expect(both.map((row) => row.status)).toEqual(['fulfilled', 'rejected']);
    expect(used).toEqual([0, 1]);
    expect(study.counts()).toEqual({ logicalRequests: 2, executions: 1, cacheHits: 0 });
  });

  it('evicts failures and a refusal does not spend a runner call', async () => {
    const runner = vi.fn(async () => 'ok').mockRejectedValueOnce(new Error('retry'));
    const beforeRun = vi.fn(async () => true).mockResolvedValueOnce(false);
    const study = createAblationStudy({ mode: 'text', scope, runner, beforeRun });
    await expect(study.runner([], rep)).rejects.toThrow(/refused/);
    const pair = await Promise.allSettled([study.runner([], rep), study.runner([], rep)]);
    expect(pair.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(await study.runner([], rep)).toBe('ok');
    expect(study.counts()).toEqual({ logicalRequests: 4, executions: 2, cacheHits: 1 });
  });

  it.each(Object.keys(scope()))(
    'does not serve a warmed control after a change to %s',
    async (field) => {
      const live = { ...scope() };
      const study = createAblationStudy({
        mode: 'text',
        scope: () => live,
        runner: async () => 'old',
      });
      await study.runner([], rep);
      live[field as keyof StudyScope] = 'new';
      await expect(study.runner([], rep)).rejects.toThrow(/scope/);
      expect(study.counts().executions).toBe(1);
    },
  );

  it('checks after the veto and before publishing scores', async () => {
    const live = { ...scope() };
    const runner = vi.fn(async () => 'ok');
    const study = createAblationStudy({
      mode: 'text',
      scope: () => live,
      runner,
      beforeRun: async () => {
        live.authorization = 'retired';
        return true;
      },
    });
    await expect(study.compare(comparison)).rejects.toThrow(/scope/);
    expect(runner).not.toHaveBeenCalled();
    const other = createAblationStudy({ mode: 'text', scope: () => live, runner });
    await expect(
      other.compare({
        ...comparison,
        answerChanged: {
          criterion: () => {
            live.generation = 'new';
            return false;
          },
        },
      }),
    ).rejects.toThrow(/scope/);
  });

  it('pins the intervention before baseline work and detaches cost from its producer', async () => {
    const ids = ['x'];
    const cost = { tokens: 4 };
    const study = createAblationStudy({
      mode: 'text',
      scope,
      runner: async (specs) => {
        ids[0] = 'y';
        if (specs.length) expect(specs).toEqual([x]);
        return { output: 'keep', cost };
      },
    });
    await study.compare({ ...comparison, specs: [{ kind: 'memory', excludeMemoryIds: ids }] });
    cost.tokens = 99;
    expect(await study.runner([x], rep)).toEqual({ output: 'keep', cost: { tokens: 4 } });
  });

  it('rejects invalid plans and unsupported identity fields before collecting controls', async () => {
    const study = createAblationStudy({ mode: 'text', scope, runner: async () => 'x' });
    const extra = { ...x, position: 'after' };
    for (const bad of [
      { specs: [] },
      { specs: [memory()] },
      { specs: [extra] },
      { samples: 0 },
      { answerChanged: {} },
    ]) {
      await expect(study.compare({ ...comparison, ...bad })).rejects.toThrow();
    }
    expect(study.counts().executions).toBe(0);
  });
});
