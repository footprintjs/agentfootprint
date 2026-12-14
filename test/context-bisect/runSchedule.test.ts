import { expect, it, vi } from 'vitest';
import {
  collectArmRuns,
  bisectCulprits,
  compareStrategyArms,
  runAblationProbe,
  runRestorationProbe,
  type Suspect,
  type StrategyArm,
  type AblationSpec,
} from '../../src/doors/observe';
import { mockEmbedder } from '../../src/memory/embedding/mockEmbedder';
import { openRunBudget } from '../../src/context-bisect/runBudget';

const embedder = mockEmbedder();
function latch() {
  let release!: () => void;
  const wait = new Promise<void>((done) => {
    release = done;
  });
  return { release, wait };
}

it.each([false, true])(
  'keeps exactly the validated arm schedule through an awaited admission (mutation %s)',
  async (mutate) => {
    const candidate = { id: 'right', facets: { model: 'right' } };
    const arms: StrategyArm[] = [{ id: 'left' }, candidate];
    const paused = latch(),
      resume = latch();
    const seen: string[] = [];
    const input = {
      arms,
      samples: 2,
      maxRuns: 20,
      embedder,
      runner: async (arm: StrategyArm) => {
        seen.push(arm.facets?.model ?? arm.id);
        return 'old';
      },
      beforeRun: async () => {
        paused.release();
        await resume.wait;
        return true;
      },
    };
    const study = compareStrategyArms(input);
    await paused.wait;
    if (mutate) {
      arms.push({ id: 'unvalidated' });
      candidate.facets.model = 'different';
      input.runner = async () => {
        seen.push('replacement');
        return 'new';
      };
    }
    resume.release();
    const result = await study;
    expect(seen).toEqual(['left', 'left', 'right', 'right']);
    expect(result.runsUsed).toBe(4);
    expect(result.arms.map((row) => row.armId)).toEqual(['left', 'right']);
  },
);

it.each([false, true])(
  'pins repetitions and removals before bisection begins (mutation %s)',
  async (mutate) => {
    const removed = ['one'];
    const suspects: Suspect[] = [
      {
        source: 'a',
        stageName: 'Context',
        kind: 'injection',
        score: 1,
        hasContentEvidence: true,
        structuralScore: 1,
        edgePath: [],
        ablation: { kind: 'injection', excludeInjectionIds: removed },
      },
    ];
    const seen: string[] = [];
    const rerun = {
      samples: 2,
      originalOutput: 'old',
      outcomeChanged: (a: string, b: string) => a !== b,
      runner: async (specs: readonly AblationSpec[]) => {
        if (mutate) {
          rerun.samples = 5;
          removed[0] = 'other';
        }
        const spec = specs[0];
        seen.push(spec?.kind === 'injection' ? spec.excludeInjectionIds[0] : 'baseline');
        return specs.length ? 'new' : 'old';
      },
    };
    const result = await bisectCulprits({ suspects, rerun, embedder, maxProbes: 2, maxRuns: 12 });
    expect(seen).toEqual(['baseline', 'baseline', 'one', 'one']);
    expect(result.runsUsed).toBe(4);
    expect(result.verdict).toBe('confirmed');
  },
);

it.each([false, true])(
  'checks the signal after runner resolution before any actual entry (abort %s)',
  async (abort) => {
    for (const execute of [runAblationProbe, runRestorationProbe]) {
      const controller = new AbortController();
      const runner = vi.fn(async () => 'old');
      const rerun = {
        samples: 2,
        originalOutput: 'old',
        get runner() {
          if (abort) controller.abort();
          return runner;
        },
      };
      const operation = execute({ embedder, rerun, signal: controller.signal }, []);
      if (abort) await expect(operation).rejects.toMatchObject({ reason: 'aborted', runsUsed: 0 });
      else expect((await operation).samples).toBe(2);
      expect(runner).toHaveBeenCalledTimes(abort ? 0 : 2);
    }
  },
);

it('never promotes an upper bound to the caller’s more generous limit', async () => {
  const gate = openRunBudget({ maxRuns: 20 }, { kind: 'upper-bound', runs: 1 });
  const runner = vi.fn(async () => 'old');
  const target = { kind: 'ablation' as const, specs: [] };
  await gate(target, 0, runner);
  await expect(gate(target, 1, runner)).rejects.toMatchObject({ reason: 'limit', runsUsed: 1 });
  expect(runner).toHaveBeenCalledTimes(1);
});

it('does not lose an arm removed by the caller during admission', async () => {
  const arms = [{ id: 'base' }, { id: 'other', facets: { model: 'new' } }];
  const study = await compareStrategyArms({
    arms,
    embedder,
    samples: 2,
    runner: async () => 'old',
    beforeRun: async () => {
      arms.pop();
      return true;
    },
  });
  expect(study.arms.map((arm) => arm.armId)).toEqual(['base', 'other']);
  expect(study.runsUsed).toBe(4);
});
it('honors cancellation in the last outcome callback', async () => {
  const ctrl = new AbortController();
  let scored = 0;
  const operation = runAblationProbe(
    {
      embedder,
      signal: ctrl.signal,
      rerun: {
        originalOutput: 'old',
        samples: 2,
        runner: async () => 'old',
        outcomeChanged: () => {
          if (++scored === 2) ctrl.abort();
          return false;
        },
      },
    },
    [],
  );
  await expect(operation).rejects.toMatchObject({ reason: 'aborted', runsUsed: 2 });
});
it('hands a stable plain target to both the hook and the captured receiver', async () => {
  const units = [{ id: 'a' }];
  class Owner {
    #name = 'original';
    originalOutput = 'old';
    samples = 2;
    async runner(input: readonly { id: string }[]) {
      expect(input).toEqual([{ id: 'a' }]);
      return this.#name;
    }
  }
  const captured = new Owner();
  const result = await runRestorationProbe(
    {
      embedder,
      rerun: captured,
      beforeRun: async (next) => {
        if (next.kind !== 'restoration') return false;
        expect(Object.isFrozen(next.units[0])).toBe(true);
        units[0].id = 'late';
        captured.runner = async () => {
          throw Error('changed');
        };
        return true;
      },
    },
    units,
  );
  expect(result.samples).toBe(2);
});

it('keeps a single raw observation and refuses invalid or vetoed direct collections', async () => {
  const entered: unknown[] = [];
  const runner = async (_arm: unknown, run: { seed: number }) => {
    entered.push(run.seed);
    return 'answer';
  };
  for (const samples of [0, NaN, 1.5, -1])
    await expect(collectArmRuns({ id: 'a' }, runner, samples)).rejects.toThrow('samples');
  await expect(
    collectArmRuns({ id: 'a' }, runner, 1, { beforeRun: () => false }),
  ).rejects.toMatchObject({ runsUsed: 0 });
  expect(entered).toEqual([]);
  expect((await collectArmRuns({ id: 'a' }, runner, 1)).answers).toEqual(['answer']);
  expect(entered).toEqual([0]);
});
