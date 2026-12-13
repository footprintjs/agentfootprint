import { describe, expect, it } from 'vitest';
import {
  bisectCulprits,
  removableSources,
  type AblationSpec,
  type Suspect,
} from '../../src/context-bisect/index.js';
import { concludeReport } from '../../src/context-bisect/conclusion.js';
import { mockEmbedder } from '../../src/doors/memory.js';

const memory = (id: string, source = 'history'): Suspect => ({
  source,
  stageName: 'retrieval',
  kind: 'memory',
  edgePath: [],
  score: 1,
  structuralScore: 1,
  hasContentEvidence: false,
  ablation: { kind: 'memory', excludeMemoryIds: [id] },
});
const clear = (suspect: Suspect): Suspect => ({
  ...suspect,
  verdict: { verdict: 'not-confirmed', claim: 'No change.' },
});
const ids = (specs: readonly AblationSpec[]) =>
  specs.flatMap((s) => (s.kind === 'memory' ? s.excludeMemoryIds : []));
function fixture(flip: (set: string[], rep: number) => boolean) {
  const probes: string[][] = [];
  const config = {
    embedder: mockEmbedder(),
    rerun: {
      originalOutput: 'same',
      samples: 3,
      outcomeChanged: (a: string, b: string) => a !== b,
      runner: async (specs: readonly AblationSpec[], { seed }: { seed: number }) => {
        const set = ids(specs);
        if (seed === 0) probes.push(set);
        return flip(set, seed) ? 'changed' : 'same';
      },
    },
  };
  return { config, probes };
}
const x = memory('x'),
  y = memory('y');

describe('removal identity', () => {
  it.each([
    [x, y],
    [y, x],
  ])('isolates the right memory even when both labels match', async (first, second) => {
    const { config, probes } = fixture((set) => set.includes('y'));
    const found = await bisectCulprits({ ...config, suspects: [first, second] });
    expect(found.culprits).toEqual([[y]]);
    expect(probes).toContainEqual(['x']);
    expect(probes).toContainEqual(['y']);
    expect(found.probes.map((p) => ids(p.specs!))).toEqual(probes);
  });
  it('keeps both independent suspects and removes a duplicate intervention only once', async () => {
    const { config, probes } = fixture((set) => set.length > 0);
    const found = await bisectCulprits({ ...config, suspects: [x, memory('x', 'alias'), y] });
    expect(probes).toEqual([[], ['x', 'y'], ['x'], ['y']]);
    expect(found.culprits).toEqual([[x], [y]]);
  });
  it('keeps a singleton label containing a pair separator distinct from that pair', async () => {
    const a = memory('x', 'left'),
      b = memory('y', 'right'),
      c = memory('z', "left'|memory 'right");
    const { config, probes } = fixture((set) => set.join(',') === 'x,y');
    const found = await bisectCulprits({ ...config, suspects: [a, b, c] });
    expect(probes).toContainEqual(['x', 'y']);
    expect(found.culprits).toEqual([[a, b]]);
  });
  it('preserves kind, array order and boundaries in the removable choices', () => {
    const suspects: Suspect[] = [
      x,
      y,
      memory('x', 'alias'),
      memory('x|y'),
      { ...x, ablation: { kind: 'memory', excludeMemoryIds: ['x', 'y'] } },
      { ...x, ablation: { kind: 'memory', excludeMemoryIds: ['y', 'x'] } },
      { ...x, kind: 'injection', ablation: { kind: 'injection', excludeInjectionIds: ['x'] } },
    ];
    const sources = removableSources({
      suspects,
      step: 'review',
      stepName: 'Review',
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
    });
    expect(sources.map((s) => s.spec)).toEqual(
      suspects.filter((_, i) => i !== 2).map((s) => s.ablation),
    );
  });
});

describe('a pair requires two negative single controls', () => {
  it('does not spend a pair probe when the second control was never run', async () => {
    const { config, probes } = fixture((set) => set.includes('y'));
    const report = await concludeReport({
      suspects: [clear(x), y],
      removable: [x, y],
      dropped: undefined,
      baselineStable: true,
      config,
    });
    expect(report).toMatchObject({ kind: 'inconclusive', tested: 1, removable: 2, named: [] });
    expect(probes).toEqual([]);
  });
  it('pairs distinct negative controls once despite aliases and a shared label', async () => {
    const { config, probes } = fixture((set) => set.length === 2);
    const suspects = [clear(x), clear(memory('x', 'different')), clear(y)];
    const report = await concludeReport({
      suspects,
      removable: suspects,
      dropped: undefined,
      baselineStable: true,
      config,
    });
    expect(probes).toEqual([['x', 'y']]);
    expect(report.kind).toBe('redundant-pair');
    expect(report.pairSearch?.probes[0].specs).toEqual([x.ablation, y.ablation]);
  });
  it.each([true, false])(
    'refuses mixed single evidence in either search (whole flips: %s)',
    async (whole) => {
      const { config } = fixture((set, rep) =>
        set.length === 3 ? whole : set.includes('x') && (set.includes('y') || rep === 0),
      );
      const found = await bisectCulprits({ ...config, suspects: [x, y, memory('z')] });
      expect(found).toMatchObject({ verdict: 'inconclusive', culprits: [] });
    },
  );
  it('withholds a cross-half pair when the budget cannot verify both controls', async () => {
    const { config, probes } = fixture((set) => set.includes('y') && set.includes('x'));
    const found = await bisectCulprits({
      ...config,
      suspects: [x, memory('a'), y, memory('b')],
      maxProbes: 7,
    });
    expect(probes).toContainEqual(['x', 'y']);
    expect(probes).not.toContainEqual(['y']);
    expect(found).toMatchObject({ verdict: 'inconclusive', culprits: [], runsUsed: 21 });
  });
  it('checks the omitted single after minimization and preserves rank order', async () => {
    const { config, probes } = fixture(
      (set) => set.includes('y') && (set.includes('x') || set.length === 1),
    );
    const found = await bisectCulprits({ ...config, suspects: [x, memory('a'), y, memory('b')] });
    expect(probes).toContainEqual(['x', 'y']);
    expect(probes).toContainEqual(['y']);
    expect(found.culprits).toEqual([[y]]);
  });
});
