import { describe, expect, it } from 'vitest';
import {
  bisectCulprits,
  checkArmApplied,
  verdictForArm,
  compareStrategyArms,
  matchArm,
  localizeContextBug,
  rerunWithoutSources,
  type ContextBugReport,
  type StrategyArm,
} from '../../src/doors/observe.js';
import { mockEmbedder } from '../../src/doors/memory.js';

const embedder = mockEmbedder();
const answerChanged = (a: string, b: string) => a !== b;
const originalAnswer = 'asked';
const ablation = { kind: 'tool' as const, ignoredTools: ['optional_lookup'] };
const report: ContextBugReport = {
  step: 'answer',
  stepName: 'answer',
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
  suspects: [
    {
      kind: 'tool',
      source: 'optional_lookup',
      stageName: 'menu',
      score: 1,
      structuralScore: 1,
      hasContentEvidence: false,
      edgePath: [],
      ablation,
    },
  ],
};
const control = { id: 'control', facets: { model: 'A' } };
const variant = { id: 'variant', facets: { model: 'B' } };

describe('the unchanged scenario must reproduce on every repetition', () => {
  it('uses the same baseline check for removal and restoration in one report', async () => {
    const rerun = {
      runner: async (specs: readonly unknown[], { seed }: { seed: number }) =>
        specs.length || seed === 1 ? 'pointed' : originalAnswer,
      originalOutput: originalAnswer,
      outcomeChanged: answerChanged,
      samples: 3,
    };
    const result = await localizeContextBug({
      atStep: 'call#0',
      artifacts: {
        snapshot: {
          commitLog: [
            {
              runtimeStageId: 'call#0',
              stageId: 'call',
              idx: 0,
              trace: [],
              overwrite: {},
              updates: {},
            },
          ],
        } as never,
      },
      embedder,
      rerun,
      missingContext: { available: [{ id: 'lost' }], sent: [], rerun },
    });
    for (const baseline of [result.baseline, result.restorationBaseline]) {
      expect(baseline).toMatchObject({
        flips: 1,
        baselineCheck: { rule: 'zero-flips', stable: false, comparisons: 3 },
      });
    }
    expect(result.honestyFlags.filter((f) => f.flag === 'baseline-unstable')).toHaveLength(2);
    expect(result.dropped?.[0].verdict?.verdict).toBe('inconclusive');
  });

  it.each([
    [0, 3],
    [1, 3],
    [1, 2],
    [2, 3],
  ])('%i flips in %i runs', async (flips, samples) => {
    const output = (changed: boolean, seed: number) =>
      changed || seed < flips ? 'pointed' : originalAnswer;
    const runner = async (specs: readonly unknown[], { seed }: { seed: number }) =>
      output(specs.length > 0, seed);
    const common = { samples, embedder, originalAnswer, answerChanged };
    const removal = await rerunWithoutSources({
      ...common,
      report,
      ignore: [ablation],
      runner,
      checkBaseline: true,
    });
    const search = await bisectCulprits({
      suspects: report.suspects,
      embedder,
      rerun: { samples, originalOutput: originalAnswer, outcomeChanged: answerChanged, runner },
    });
    const study = await compareStrategyArms({
      ...common,
      arms: [control, variant],
      runner: async (arm, { seed }) => ({
        output: output(arm.id === variant.id, seed),
        manifest: { llm: { model: arm.facets?.model } },
      }),
    });
    const expected = flips === 0 ? 'confirmed' : 'inconclusive';
    expect(removal.verdict?.verdict).toBe(expected);
    expect(search.verdict).toBe(expected);
    expect(study.arms[1].verdict?.verdict).toBe(expected);
    expect(removal.whatChanged.answerFlipped).toBe(true);
    for (const row of [removal.baseline, search.probes[0].stats, study.arms[0].runs]) {
      expect(row).toMatchObject({
        flips,
        samples,
        baselineCheck: {
          rule: 'zero-flips',
          stable: flips === 0,
          reference: 'prior-run',
          comparisons: samples,
        },
      });
    }
  });
});

const study = (models: readonly (string | undefined)[], side: string, flips = 3) =>
  compareStrategyArms({
    arms: [variant, control],
    baselineArmId: control.id,
    embedder,
    answerChanged,
    samples: 3,
    runner: async (arm, { seed }) => {
      const model = arm.id === side ? models[seed] : arm.facets?.model;
      const output = arm.id === variant.id && seed < flips ? 'pointed' : originalAnswer;
      return model === undefined ? output : { output, manifest: { llm: { model } } };
    },
  });

describe('application evidence is independent of outcome stability', () => {
  it.each(['control', 'variant'])(
    'withholds the verdict for missing or contradicted %s runs',
    async (side) => {
      const model = side === 'control' ? 'A' : 'B';
      for (const [models, evidence, repetitions] of [
        [[undefined, undefined, undefined], 'absent', ['absent', 'absent', 'absent']],
        [[undefined, model, undefined], 'partial', ['absent', 'matched', 'absent']],
        [[model, model, 'wrong'], 'contradicted', ['matched', 'matched', 'contradicted']],
        [[undefined, 'wrong', model], 'contradicted', ['absent', 'contradicted', 'matched']],
      ] as const) {
        const result = await study(models, side);
        expect(result.runsUsed).toBe(6);
        expect(result.baselineStable).toBe(true);
        expect(result.arms.find((a) => a.armId === side)?.application).toMatchObject({
          evidence,
          repetitions,
          manifestsSeen: models.filter(Boolean).length,
          applied: false,
        });
        expect(result.arms[0].runs.flips).toBe(3);
        expect(result.arms[0].verdict?.verdict).toBe('inconclusive');
        expect(result.arms[0].verdict?.claim).toContain(side);
        expect(result.summary).not.toContain("Answered differently: 'variant'");
      }
    },
  );

  it.each([
    [0, 'not-confirmed'],
    [1, 'inconclusive'],
    [2, 'confirmed'],
    [3, 'confirmed'],
  ] as const)('retains a strict intervention majority at %i/3', async (n, expected) => {
    const r = await study(['A', 'A', 'A'], 'control', n);
    expect(r.arms[0].verdict?.verdict).toBe(expected);
    expect(r.arms[1].runs.baselineCheck).toMatchObject({
      reference: 'baseline-arm',
      comparisons: 2,
    });
    for (const arm of r.arms)
      expect(arm.application).toMatchObject({ applied: true, checked: true, evidence: 'verified' });
  });

  it.each([
    { unsupportedPosition: 'first' },
    { memory: { position: 'first' } },
    { model: 42 },
    { reactMode: 'other' },
  ])('rejects invalid JS facets before collection', async (facets) => {
    let calls = 0;
    const invalid = { id: 'invalid', facets } as unknown as StrategyArm;
    const arms = [control, invalid];
    await expect(
      compareStrategyArms({ arms, embedder, runner: async () => String(++calls) }),
    ).rejects.toThrow(/facet/i);
    expect(calls).toBe(0);
    expect(() => checkArmApplied(invalid, {})).toThrow(/facet/i);
    expect(() => matchArm(arms, {})).toThrow(/facet/i);
  });

  it('does not count a configuration match as evidence of a removal or an undeclared control', async () => {
    const ablations = [{ kind: 'arg' as const, source: 'position', note: 'move' }];
    for (const arms of [
      [control, { id: 'variant', ablations }],
      [control, { ...variant, ablations }],
      [{ id: 'control' }, variant],
    ]) {
      const result = await compareStrategyArms({
        arms,
        embedder,
        answerChanged,
        runner: async (arm) => ({
          output: arm.id,
          manifest: { llm: { model: arm.facets?.model } },
        }),
      });
      expect(result.arms[1].verdict?.verdict).toBe('inconclusive');
      expect(result.arms.some((a) => a.application.evidence === 'unverifiable')).toBe(true);
    }
  });

  it.each(['A', 'B'])(
    'keeps the first challenger model %s when the same manifest is reused',
    async (first) => {
      const manifest = { llm: { model: 'A' } };
      const result = await compareStrategyArms({
        arms: [control, variant],
        embedder,
        answerChanged,
        samples: 3,
        runner: async (arm, { seed }) => {
          manifest.llm.model = arm === control ? 'A' : seed === 0 ? first : 'B';
          return { output: arm.id, manifest };
        },
      });
      const [baseline, challenger] = result.arms;
      expect(baseline.application.applied).toBe(true);
      expect(challenger.runs.flips).toBe(3);
      expect(challenger.application).toMatchObject({
        manifestsSeen: 3,
        applied: first === 'B',
        repetitions: [first === 'B' ? 'matched' : 'contradicted', 'matched', 'matched'],
        mismatches: first === 'B' ? [] : [{ facet: 'model', declared: 'B', observed: 'A' }],
      });
      expect(challenger.verdict?.verdict).toBe(first === 'B' ? 'confirmed' : 'inconclusive');
    },
  );

  it('retains the actual mismatch if a runner reuses its manifest object', async () => {
    const manifest = { llm: { model: 'A' } };
    const result = await compareStrategyArms({
      arms: [control, variant],
      embedder,
      answerChanged,
      runner: async (arm, { seed }) => {
        manifest.llm.model = seed === 0 ? 'wrong' : arm.facets!.model!;
        return { output: arm.id, manifest };
      },
    });
    expect(result.arms[1].verdict?.verdict).toBe('inconclusive');
    for (const arm of result.arms) expect(arm.application.repetitions?.[0]).toBe('contradicted');
  });
});

describe('the evidence names the comparison', () => {
  it('holds overlapping declarations when the same configuration satisfies both', async () => {
    const result = await compareStrategyArms({
      arms: [control, { id: 'variant', facets: { provider: 'local' } }],
      embedder,
      answerChanged,
      runner: async (arm) => ({
        output: arm.id,
        manifest: { llm: { model: 'A', provider: 'local' } },
      }),
    });
    expect(result.arms[1].runs.flips).toBe(3);
    expect(result.arms[1].verdict?.verdict).toBe('inconclusive');
  });

  it('preserves the caller arm object while checking the original declaration', async () => {
    const other = { id: 'variant', facets: { model: 'B' } };
    const result = await compareStrategyArms({
      arms: [control, other],
      embedder,
      answerChanged,
      runner: async (arm) => {
        if (arm === control) other.facets.model = 'A';
        return {
          output: arm === control ? 'asked' : 'pointed',
          manifest: { llm: { model: arm.facets?.model } },
        };
      },
    });
    expect(result.arms[1].runs.flips).toBe(3);
    expect(result.arms[1].application.evidence).toBe('contradicted');
    expect(result.arms[1].verdict?.verdict).toBe('inconclusive');
  });

  it('requires distinct, complete evidence in the standalone verdict helper', async () => {
    const result = await study(['A', 'A', 'A'], 'control');
    const [variantRow, baseline] = result.arms;
    const context = {
      baselineArmId: control.id,
      baselineStable: true,
      baselineStats: baseline.runs,
      band: result.nullBand,
      outsideNullBand: true,
      application: variantRow.application,
      baselineApplication: baseline.application,
    };
    const read = (patch: Partial<typeof context>) =>
      verdictForArm(variant.id, variantRow.runs, { ...context, ...patch }).verdict;
    expect(read({})).toBe('confirmed');
    expect(read({ baselineStats: { ...baseline.runs, flips: 1 } })).toBe('inconclusive');
    expect(read({ baselineApplication: undefined })).toBe('inconclusive');
    expect(read({ baselineApplication: variantRow.application })).toBe('inconclusive');
    expect(read({ application: { ...variantRow.application, manifestsSeen: 1 } })).toBe(
      'inconclusive',
    );
    expect(
      read({
        application: { ...variantRow.application, repetitions: ['matched', 'absent', 'matched'] },
      }),
    ).toBe('inconclusive');
  });
});

it('applies one captured receiver to the unchanged control and its intervention', async () => {
  class Study {
    #prior = originalAnswer;
    originalAnswer = originalAnswer;
    report = report;
    ignore = [ablation];
    embedder = embedder;
    answerChanged = answerChanged;
    samples = 2;
    checkBaseline = true;
    maxRuns = 4;
    async runner(specs: readonly unknown[]) {
      return specs.length ? 'new' : this.#prior;
    }
    beforeRun = () => {
      this.runner = async () => {
        throw new Error('unexpected replacement');
      };
      return true;
    };
  }
  const result = await rerunWithoutSources(new Study());
  expect(result.baseline).toMatchObject({ flips: 0, baselineCheck: { stable: true } });
  expect(result.verdict?.verdict).toBe('confirmed');
});
