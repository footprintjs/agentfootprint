import { flowChart, FlowChartExecutor } from 'footprintjs';
import { describe, expect, it } from 'vitest';
import {
  bisectCulprits,
  localizeContextBug,
  rerunWithoutSources,
  type Suspect,
} from '../../src/doors/observe.js';
import { mockEmbedder } from '../../src/doors/memory.js';

const config = {
  samples: 3,
  originalOutput: 'same',
  outcomeChanged: (a: string, b: string) => a !== b,
};
const injection = (sourceId: string) => ({
  source: 'instructions',
  sourceId,
  rawContent: 'needle',
});
type State = {
  systemPromptInjections: ReturnType<typeof injection>[];
  messagesInjections: ReturnType<typeof injection>[];
  answer: string;
};

async function aliases(
  mode: 'joint' | 'single' | 'mixed' | 'repeat' | 'y' | 'unstable',
  maxSuspects: number,
  limit?: number,
) {
  const chart = flowChart<State>(
    'System',
    async (state) => {
      state.systemPromptInjections = [injection('x')];
    },
    'system',
  )
    .addFunction(
      'Messages',
      async (state) => {
        state.messagesInjections = [injection('x'), injection('y')];
      },
      'messages',
    )
    .addFunction(
      'Read',
      async (state) => {
        state.answer =
          state.systemPromptInjections[0].rawContent +
          state.messagesInjections.map((row) => row.rawContent).join('-');
      },
      'read',
    )
    .build();
  const executor = new FlowChartExecutor(chart);
  await executor.run({});
  const probes: string[] = [];
  let x = 0;
  const report = await localizeContextBug({
    artifacts: { snapshot: executor.getSnapshot() },
    atStep: 'read#2',
    maxSuspects: limit,
    embedder: mockEmbedder(),
    rerun: {
      ...config,
      maxSuspects,
      runner: async (specs, { seed }) => {
        const set = specs
          .flatMap((s) => (s.kind === 'injection' ? s.excludeInjectionIds : []))
          .join('+');
        if (seed === 0) {
          if (set === 'x') x++;
          probes.push(set || 'baseline');
        }
        const single =
          set === 'x' &&
          (mode === 'single' || (mode === 'mixed' && seed === 1) || (mode === 'repeat' && x === 2));
        return {
          output:
            single ||
            (mode === 'unstable' && set === '' && seed === 1) ||
            (mode === 'y' && set === 'y') ||
            set === 'x+y'
              ? 'changed'
              : 'same',
          cost: { loops: specs.length ? 1 : 3 },
        };
      },
    },
  });
  const rows = report.suspects.filter((s) => s.detail?.injectionId === 'x');
  if (limit === undefined || limit >= 3) {
    expect(rows.map((s) => s.source)).toEqual(['system#0', 'messages#1']);
    expect(rows[0].runs).toEqual(rows[1].runs);
    expect(rows[0].verdict).toEqual(rows[1].verdict);
  }
  return { probes, rows, conclusion: report.conclusion, report };
}

describe('a two-removal budget reserves both distinct controls', () => {
  it('keeps the same reference miss count on both writers without another probe', async () => {
    const { probes, rows, report } = await aliases('unstable', 2);
    expect(probes).toEqual(['baseline', 'x', 'y']);
    expect(report.baseline?.baselineCheck?.stable).toBe(false);
    for (const row of rows) {
      expect(row.verdict?.verdict).toBe('inconclusive');
      expect(row.verdict?.claim).toContain('did not reproduce the reference in 1/3 reruns');
    }
  });

  it.each([1, 2, 3])('keeps y when the display limit is %i', async (limit) => {
    for (const mode of ['y', 'joint'] as const) {
      const { probes, conclusion, report } = await aliases(mode, 2, limit);
      expect(report.suspects.map((s) => s.detail?.injectionId)).toEqual(
        limit === 3 ? ['x', 'x', 'y'] : ['x', 'y'],
      );
      expect(probes).toEqual(mode === 'y' ? ['baseline', 'x', 'y'] : ['baseline', 'x', 'y', 'x+y']);
      expect(conclusion).toMatchObject({
        kind: mode === 'y' ? 'one-cause' : 'redundant-pair',
        tested: 2,
        removable: 2,
      });
      expect(conclusion?.named.map((s) => s.detail?.injectionId)).toEqual(
        mode === 'y' ? ['y'] : ['x', 'y'],
      );
    }
  });
});

it.each(['unchanged', 'pending', 'returned'])(
  'keeps the named removal through %s array reuse',
  async (when) => {
    const { report } = await aliases('joint', 2);
    const ids = ['y'];
    const suspects = report.suspects.map((s) =>
      s.detail?.injectionId === 'y'
        ? {
            ...s,
            ablation: { kind: 'injection' as const, excludeInjectionIds: ids },
          }
        : s,
    );
    const attempted: string[][] = [];
    const pending = rerunWithoutSources({
      report: { ...report, suspects },
      ignore: ['y'],
      checkBaseline: true,
      originalAnswer: 'same',
      embedder: mockEmbedder(),
      answerChanged: config.outcomeChanged,
      samples: 3,
      runner: async (specs, { seed }) => {
        const targets = specs.flatMap((s) => (s.kind === 'injection' ? s.excludeInjectionIds : []));
        if (seed === 0) attempted.push(targets);
        return targets.includes('x') ? 'changed' : 'same';
      },
    });
    if (when === 'pending') ids[0] = 'x';
    const result = await pending;
    if (when === 'returned') ids[0] = 'x';
    expect(attempted).toEqual([[], ['y']]);
    expect(result.removed).toEqual([{ kind: 'injection', excludeInjectionIds: ['y'] }]);
    expect(result.verdict?.verdict).toBe('not-confirmed');
  },
);

describe('one removal for two native write occurrences', () => {
  it.each(['joint', 'repeat'] as const)(
    'takes one x control before a verified pair (%s)',
    async (mode) => {
      const { probes, conclusion } = await aliases(mode, 3);
      expect(probes).toEqual(['baseline', 'x', 'y', 'x+y']);
      expect(conclusion).toMatchObject({ kind: 'redundant-pair', tested: 2, removable: 2 });
    },
  );
  it('uses the second control slot for y and never pairs a positive single', async () => {
    const { probes, conclusion } = await aliases('single', 2);
    expect(probes).toEqual(['baseline', 'x', 'y']);
    expect(conclusion).toMatchObject({ kind: 'one-cause', tested: 2, flippedAlone: 1 });
  });
  it('withholds the joint claim on any mixed control', async () => {
    const { probes, conclusion } = await aliases('mixed', 3);
    expect(probes).toEqual(['baseline', 'x', 'y']);
    expect(conclusion?.kind).toBe('inconclusive');
  });
  it('an alias does not stand in for an untested y or an independent cost placebo', async () => {
    const { probes, rows, conclusion } = await aliases('joint', 1);
    expect(probes).toEqual(['baseline', 'x']);
    expect(conclusion).toMatchObject({ kind: 'inconclusive', tested: 1 });
    expect(rows.map((r) => r.cost?.stable)).toEqual([false, false]);
  });
});

it.each(['pending', 'returned'])('detaches the caller’s id array while %s', async (when) => {
  const ids = ['y'];
  const suspects: Suspect[] = [['x'], ids].map((excludeMemoryIds) => ({
    kind: 'memory',
    source: 'history',
    stageName: 'Read',
    edgePath: [],
    score: 1,
    structuralScore: 1,
    hasContentEvidence: false,
    ablation: { kind: 'memory', excludeMemoryIds },
  }));
  const attempted: string[][] = [];
  const pending = bisectCulprits({
    suspects,
    embedder: mockEmbedder(),
    rerun: {
      ...config,
      runner: async (specs, { seed }) => {
        const names = specs.flatMap((s) => (s.kind === 'memory' ? s.excludeMemoryIds : []));
        if (seed === 0) attempted.push(names);
        return names.includes('y') ? 'changed' : 'same';
      },
    },
  });
  if (when === 'pending') ids[0] = 'x';
  const result = await pending;
  if (when === 'returned') ids[0] = 'x';
  expect(attempted).toEqual([[], ['x', 'y'], ['x'], ['y']]);
  const saved = JSON.parse(JSON.stringify(result));
  expect(saved.probes[3].specs).toEqual([{ kind: 'memory', excludeMemoryIds: ['y'] }]);
  expect(saved.culprits[0][0].ablation).toEqual(saved.probes[3].specs[0]);
});
