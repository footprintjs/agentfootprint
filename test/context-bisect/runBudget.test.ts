import { expect, it, vi } from 'vitest';
import {
  bisectCulprits,
  localizeContextBug,
  llmCallIdsFromEvents,
  type CapturedEventLike,
  type LocalizeContextBugOptions,
  type AblationSpec,
  compareStrategyArms,
  planAblationRuns,
  runAblationProbe,
  runRestorationProbe,
  walkTrajectory,
  type Suspect,
} from '../../src/doors/observe';
import { mockEmbedder } from '../../src/memory/embedding/mockEmbedder';

import { Agent } from '../../src/core/Agent';
import { mock } from '../../src/adapters/llm/MockProvider';
import { defineFact } from '../../src/injection-engine/factories/defineFact';

const embedder = mockEmbedder();
const suspects: Suspect[] = [
  {
    source: 'context#a',
    stageName: 'Context',
    kind: 'injection',
    score: 1,
    structuralScore: 1,
    hasContentEvidence: true,
    edgePath: [],
    ablation: { kind: 'injection', excludeInjectionIds: ['a'] },
  },
];
const arms = [{ id: 'original' }, { id: 'other', facets: { model: 'other' } }];
const scenario = () => {
  const runner = vi.fn(async (specs: readonly unknown[]) => (specs.length ? 'new' : 'old'));
  const rerun = {
    runner,
    originalOutput: 'old',
    outcomeChanged: (a: string, b: string) => a !== b,
  };
  return { runner, rerun, suspects, embedder };
};

it.each([0, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, null])(
  'rejects invalid limits %s before the baseline',
  async (value) => {
    const input = scenario();
    for (const key of ['maxProbes', 'maxCulprits', 'maxRuns']) {
      const operation = bisectCulprits({ ...input, [key]: value });
      if (key === 'maxRuns' && value === 0)
        await expect(operation).rejects.toMatchObject({ reason: 'limit', runsUsed: 0 });
      else await expect(operation).rejects.toThrow(key);
    }
    await expect(
      runAblationProbe({ ...input, rerun: { ...input.rerun, samples: value as number } }, []),
    ).rejects.toThrow('samples');
    await expect(
      walkTrajectory(
        { frames: [], prelude: [], honestyFlags: [] },
        { ...input, maxAblations: value as number },
      ),
    ).rejects.toThrow('maxAblations');
    expect(input.runner).not.toHaveBeenCalled();
  },
);

it('charges the baseline to the probe cap and counts only fresh probes', async () => {
  const input = scenario();
  expect(planAblationRuns({ kind: 'bisect', ...input, maxProbes: 2 })).toEqual({
    kind: 'upper-bound',
    runs: 6,
  });
  const first = await bisectCulprits({ ...input, maxProbes: 1 });
  expect(first).toMatchObject({ verdict: 'inconclusive', culprits: [], runsUsed: 3 });
  const beforeRun = vi.fn(() => true);
  const result = await bisectCulprits({ ...input, maxProbes: 2, beforeRun });
  expect(result.verdict).toBe('confirmed');
  expect(result.culprits).toHaveLength(1);
  expect(result.runsUsed).toBe(6);
  expect(beforeRun).toHaveBeenCalledTimes(6);
  expect(input.runner).toHaveBeenCalledTimes(9);
});

it('declines a fixed comparison up front, then stops a different study mid-arm', async () => {
  const runner = vi.fn(async () => 'same');
  const input = { arms, runner, embedder, samples: 1 };
  expect(planAblationRuns({ kind: 'arms', ...input })).toEqual({ kind: 'exact', runs: 4 });
  await expect(compareStrategyArms({ ...input, maxRuns: 3 })).rejects.toMatchObject({
    runsUsed: 0,
    reason: 'limit',
  });
  expect(runner).not.toHaveBeenCalled();
  const seen: unknown[] = [];
  await expect(
    compareStrategyArms({
      ...input,
      beforeRun: async (next) => {
        if (next.kind !== 'arm') throw Error('wrong route');
        seen.push([next.arm.id, next.rep, next.runsUsed]);
        return next.runsUsed !== 3;
      },
    }),
  ).rejects.toMatchObject({ reason: 'refused', runsUsed: 3 });
  expect(seen).toEqual([
    ['original', 0, 0],
    ['original', 1, 1],
    ['other', 0, 2],
    ['other', 1, 3],
  ]);
  expect(runner).toHaveBeenCalledTimes(3);
});

it('checks abort after the hook and after entry, including the last repetition', async () => {
  const input = scenario();
  const abort = new AbortController();
  await expect(
    runAblationProbe(
      {
        ...input,
        signal: abort.signal,
        beforeRun: async () => {
          abort.abort();
          return true;
        },
      },
      [],
    ),
  ).rejects.toMatchObject({ reason: 'aborted', runsUsed: 0 });
  expect(input.runner).not.toHaveBeenCalled();
  const other = new AbortController();
  let entered = 0;
  await expect(
    runRestorationProbe(
      {
        embedder,
        signal: other.signal,
        rerun: {
          originalOutput: 'old',
          runner: async () => {
            if (++entered === 3) other.abort();
            return 'old';
          },
        },
      },
      [],
    ),
  ).rejects.toMatchObject({ reason: 'aborted', runsUsed: 3 });
});

it('plans optional baselines, restoration and adaptive pair bounds without calling a runner', () => {
  const { rerun, runner } = scenario();
  expect(planAblationRuns({ kind: 'removal', checkBaseline: true }).runs).toBe(6);
  expect(planAblationRuns({ kind: 'removal' }).runs).toBe(3);
  expect(planAblationRuns({ kind: 'probe', samples: 1 }).runs).toBe(2);
  expect(planAblationRuns({ kind: 'walk', rerun }).runs).toBe(72);
  expect(planAblationRuns({ kind: 'localize', rerun })).toEqual({ kind: 'upper-bound', runs: 48 });
  const missingContext = {
    available: [{ id: 'a' }],
    sent: [],
    rerun: { ...rerun, samples: 2, runner: async () => '' },
  };
  expect(planAblationRuns({ kind: 'localize', rerun, missingContext }).runs).toBe(52);
  expect(
    planAblationRuns({
      kind: 'localize',
      missingContext: { ...missingContext, sent: [{ id: 'a' }] },
    }).runs,
  ).toBe(0);
  expect(
    planAblationRuns({ kind: 'localize', rerun: { ...rerun, maxSuspects: 1, pairSearchTop: 4 } })
      .runs,
  ).toBe(24);
  expect(planAblationRuns({ kind: 'localize', rerun: { ...rerun, pairSearchTop: 0 } }).runs).toBe(
    18,
  );
  expect(() =>
    planAblationRuns({ kind: 'localize', rerun: { ...rerun, pairSearchTop: -1 } }),
  ).toThrow('pairSearchTop');
  expect(() =>
    planAblationRuns({ kind: 'arms', arms, samples: Number.MAX_SAFE_INTEGER }),
  ).toThrow();
  expect(runner).not.toHaveBeenCalled();
});

it('shares one budget from restoration to the second repetition of a pair', async () => {
  const WRONG = 'original';
  let builder = Agent.create({ provider: mock({ respond: () => WRONG }), model: 'mock' }).system(
    'Decide.',
  );
  for (const id of ['a', 'b'])
    builder = builder.fact(defineFact({ id, description: 'fact ' + id, data: 'Fact ' + id }));
  const agent = builder.build();
  const events: CapturedEventLike[] = [];
  agent.on('*', (event) => events.push(event as CapturedEventLike));
  await agent.run({ message: 'Decide this case.' });
  const snapshot = agent.getLastSnapshot();
  if (!snapshot) throw Error('missing snapshot');
  const original = {
    artifacts: { snapshot, events },
    atStep: llmCallIdsFromEvents(events).at(-1),
    embedder,
  };
  const seen: string[] = [];
  const entries: string[] = [];
  const rerun = {
    samples: 2,
    originalOutput: WRONG,
    maxSuspects: 2,
    pairSearchTop: 2,
    runner: async (specs: readonly AblationSpec[]) => {
      entries.push('remove' + specs.length);
      return WRONG;
    },
  };
  const extra: Partial<LocalizeContextBugOptions> = {
    missingContext: {
      available: [{ id: 'missing' }],
      sent: [],
      rerun: {
        runner: async (units) => {
          entries.push('restore' + units.length);
          return WRONG;
        },
        originalOutput: WRONG,
        samples: 2,
      },
    },
    beforeRun: (next) => {
      seen.push(next.kind + '-' + next.runsUsed + '-' + next.rep);
      return true;
    },
    maxRuns: 11,
  };
  await expect(localizeContextBug({ ...original, rerun, ...extra })).rejects.toMatchObject({
    reason: 'limit',
    runsUsed: 11,
  });
  expect(entries).toEqual([
    'restore0',
    'restore0',
    'restore1',
    'restore1',
    'remove0',
    'remove0',
    'remove1',
    'remove1',
    'remove1',
    'remove1',
    'remove2',
  ]);
  expect(seen).toHaveLength(11);
  expect(seen.at(-1)).toBe('ablation-10-0');
  const report = await localizeContextBug({ ...original, rerun, ...extra, maxRuns: 12 });
  expect(report.conclusion?.pairSearch?.runsUsed).toBe(2);
  expect(entries).toHaveLength(23);
  entries.length = 0;
  await expect(
    localizeContextBug({ ...original, rerun: { ...rerun, samples: 0 }, ...extra }),
  ).rejects.toThrow('samples');
  expect(entries).toHaveLength(0);
});

it('charges only fresh bisection probes, without inferring provider attempts', async () => {
  const input = scenario();
  let attempts = 0;
  const admission = vi.fn(() => true);
  const result = await bisectCulprits({
    ...input,
    maxRuns: 6,
    beforeRun: admission,
    rerun: {
      ...input.rerun,
      runner: async () => {
        attempts += 2; // a simulated retry inside each entry
        return 'old';
      },
    },
  });
  // The singleton search reuses the earlier removal of the entire singleton set.
  expect(result.runsUsed).toBe(6);
  expect(admission).toHaveBeenCalledTimes(6);
  expect(attempts).toBe(12);
});
it('applies the veto even to the initial walk baseline', async () => {
  const input = scenario();
  await expect(
    walkTrajectory(
      { frames: [], prelude: [], honestyFlags: [] },
      { ...input, beforeRun: () => false },
    ),
  ).rejects.toMatchObject({ reason: 'refused', runsUsed: 0 });
  expect(input.runner).not.toHaveBeenCalled();
});
