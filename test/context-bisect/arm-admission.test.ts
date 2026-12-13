import { expect, it } from 'vitest';
import { collectArmRuns, compareStrategyArms, type StrategyArm } from '../../src/doors/observe';
import { mockEmbedder } from '../../src/memory/embedding/mockEmbedder';

const embedder = mockEmbedder();
const answerChanged = (a: string, b: string) => a !== b;

it.each(['ordinary', 'hook', 'limit', 'signal'] as const)(
  'pins the expected configuration before the control runs (%s)',
  async (mode) => {
    const control = { id: 'control', facets: { model: 'a' } };
    const other = { id: 'other', facets: { model: 'b' } };
    const originals = [control, other];
    const arms = [...originals];
    const admitted: StrategyArm[] = [];
    const entered: StrategyArm[] = [];
    const guarded = mode !== 'ordinary';
    const result = await compareStrategyArms({
      arms,
      samples: 2,
      embedder,
      answerChanged,
      beforeRun:
        mode === 'hook'
          ? (next) => {
              if (next.kind !== 'arm') throw new Error('Expected an arm');
              admitted.push(next.arm);
              return true;
            }
          : undefined,
      maxRuns: mode === 'limit' ? 4 : undefined,
      signal: mode === 'signal' ? new AbortController().signal : undefined,
      runner: async (arm) => {
        if (entered.length === 0) {
          other.facets.model = 'a';
          arms.pop();
        }
        const original = originals[Math.floor(entered.length / 2)];
        expect(arm === original).toBe(!guarded);
        if (guarded) expect(Object.isFrozen(arm.facets)).toBe(true);
        if (mode === 'hook') expect(arm).toBe(admitted[entered.length]);
        entered.push(arm);
        return { output: arm.id, manifest: { llm: { model: arm.facets!.model } } };
      },
    });
    expect(entered.map((arm) => arm.id)).toEqual(['control', 'control', 'other', 'other']);
    expect(result.runsUsed).toBe(4);
    const [base, variant] = result.arms;
    expect(base.runs.baselineCheck).toMatchObject({ stable: true, comparisons: 1 });
    expect(variant.application.evidence).toBe(guarded ? 'verified' : 'contradicted');
    expect(variant.verdict?.verdict).toBe(guarded ? 'confirmed' : 'inconclusive');
  },
);

it.each(['id', 'model', 'removal'] as const)(
  'rejects a stale matching manifest after a change to %s',
  async (change) => {
    const arm = {
      id: 'control',
      facets: { model: 'a' },
      ablations: [{ kind: 'tool' as const, ignoredTools: ['one'] }],
    };
    let calls = 0;
    const task = collectArmRuns(
      arm,
      async (original) => {
        expect(original).toBe(arm);
        calls++;
        if (change === 'id') arm.id = 'other';
        else if (change === 'model') arm.facets.model = 'b';
        else arm.ablations[0].ignoredTools[0] = 'two';
        return { output: 'same answer', manifest: { llm: { model: 'a' } } };
      },
      2,
    );
    await expect(task).rejects.toThrow('Strategy arm changed');
    expect(calls).toBe(1);
  },
);

it('rejects hidden declarations before a frozen copy could drop them', async () => {
  const facets = Object.defineProperty({ model: 'a' }, 'typo', { value: 'hidden' });
  let entries = 0;
  await expect(
    compareStrategyArms({
      arms: [{ id: 'base' }, { id: 'other', facets }],
      embedder,
      beforeRun: () => {
        entries++;
        return true;
      },
      runner: async () => 'same',
    }),
  ).rejects.toThrow(/facets/);
  expect(entries).toBe(0);
});

it('keeps the captured arm runner and receiver across admission', async () => {
  class Study {
    #identity = 'expected';
    arms = [
      { id: 'a', facets: { model: 'a' } },
      { id: 'b', facets: { model: 'b' } },
    ];
    samples = 2;
    embedder = embedder;
    answerChanged = answerChanged;
    async runner(arm: StrategyArm) {
      return { output: this.#identity + arm.id, manifest: { llm: { model: arm.facets?.model } } };
    }
    beforeRun = () => {
      this.runner = async () => {
        throw new Error('unexpected replacement');
      };
      return true;
    };
  }
  const result = await compareStrategyArms(new Study());
  expect(result.arms[0].answers).toEqual(['expecteda', 'expecteda']);
  expect(result.arms[1].verdict?.verdict).toBe('confirmed');
});

it('refuses a final response that cancels while reporting its evidence', async () => {
  const controller = new AbortController();
  const run = collectArmRuns(
    { id: 'control' },
    async () => ({
      output: 'answer',
      get manifest() {
        controller.abort();
        return {};
      },
    }),
    1,
    { signal: controller.signal },
  );
  await expect(run).rejects.toMatchObject({ reason: 'aborted', runsUsed: 1 });
});
