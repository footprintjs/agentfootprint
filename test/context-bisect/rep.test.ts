import { expect, it } from 'vitest';
import {
  compareStrategyArms,
  runAblationProbe,
  runRestorationProbe,
  type AblationRunner,
} from '../../src/doors/observe';
import { mockEmbedder } from '../../src/memory/embedding/mockEmbedder';

const embedder = mockEmbedder();

it.each([true, false])(
  'restarts repetition indices per arm with manifest evidence = %s',
  async (record) => {
    const entries: unknown[] = [];
    const result = await compareStrategyArms({
      arms: [
        { id: 'base', facets: { model: 'old' } },
        { id: 'other', facets: { model: 'new' } },
      ],
      embedder,
      samples: 2,
      runner: async (arm, { rep, seed }) => {
        entries.push([arm.id, rep, seed]);
        const model = arm.id === 'base' ? 'old' : 'new';
        return record ? { output: arm.id, manifest: { llm: { model } } } : arm.id;
      },
      answerChanged: (a, b) => a !== b,
    });
    expect(entries).toEqual([
      ['base', 0, 0],
      ['base', 1, 1],
      ['other', 0, 0],
      ['other', 1, 1],
    ]);
    expect(result.runsUsed).toBe(entries.length);
    expect(result.arms[0].runs.baselineCheck).toEqual({
      rule: 'zero-flips',
      reference: 'baseline-arm',
      comparisons: 1,
      stable: true,
    });
    const state = record ? 'matched' : 'absent';
    for (const arm of result.arms) expect(arm.application.repetitions).toEqual([state, state]);
    expect(result.arms[1].verdict?.verdict).toBe(record ? 'confirmed' : 'inconclusive');
    expect(JSON.stringify(result)).not.toMatch(/seeded|seed-to-seed|own seeds|every seed/i);
  },
);

it('lets a runner select a seeded script while accepting old seed-only invocations', async () => {
  const script = ['first', 'second'];
  const calls: unknown[] = [];
  const runner: AblationRunner = async (_specs, { rep, seed }) => {
    calls.push([rep, seed]);
    return script[rep ?? seed];
  };
  const rerun = {
    runner,
    originalOutput: 'first',
    samples: 2,
    outcomeChanged: (a: string, b: string) => a !== b,
  };
  expect((await runAblationProbe({ rerun, embedder }, [])).flips).toBe(1);
  expect(calls).toEqual([
    [0, 0],
    [1, 1],
  ]);
  expect(await runner([], { seed: 1 })).toBe('second');
});

it('numbers restoration in the same order as admission even without provider seeding', async () => {
  const reps: unknown[] = [];
  await runRestorationProbe(
    {
      embedder,
      beforeRun: (next) => {
        reps.push(next.rep);
        return true;
      },
      rerun: {
        originalOutput: 'same',
        samples: 2,
        runner: async (_units, run) => {
          reps.push(run.rep);
          return 'same';
        },
      },
    },
    [{ id: 'missing' }],
  );
  expect(reps).toEqual([0, 0, 1, 1]);
});

it('reports misses against the prior answer even when the baseline never varies', async () => {
  const result = await compareStrategyArms({
    arms: [{ id: 'base' }, { id: 'other', facets: { model: 'new' } }],
    embedder,
    originalAnswer: 'asked',
    answerChanged: (a, b) => a !== b,
    samples: 3,
    runner: async () => 'pointed',
  });
  expect(result.arms[0].answers).toEqual(['pointed', 'pointed', 'pointed']);
  expect(result.summary).toContain('did not reproduce the reference in 3/3 reruns');
  expect(result.arms[1].verdict?.claim).toContain('did not reproduce the reference in 3/3 reruns');
});

it('keeps an exactly constant mock similarity inside its own band', async () => {
  const result = await compareStrategyArms({
    arms: [{ id: 'base' }, { id: 'other', facets: { model: 'new' } }],
    embedder,
    samples: 3,
    runner: async () => 'asked',
  });
  const value = 0.9999999999999998;
  expect(result.nullBand.similarity).toEqual({ min: value, mean: value, max: value, stdev: 0 });
  expect(result.nullBand.degenerate).toBe(true);
  expect(result.arms[1].outsideNullBand).toBe(false);
});
