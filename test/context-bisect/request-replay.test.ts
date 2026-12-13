import { describe, expect, it, vi } from 'vitest';
import {
  checkArmApplication,
  compareStrategyArms,
  matchArm,
  planAblationRuns,
  createCapturedRequestReplay,
  type ArmRunner,
  type PendingAblationRun,
  type StrategyArm,
} from '../../src/observe.js';
import { mockEmbedder } from '../../src/memory/index.js';
import type { LLMProvider, LLMRequest, LLMResponse } from '../../src/provider-contract/types.js';

const separator = '\n\n';
const pieces = [
  { id: 'base', text: 'Keep the base.', removable: true },
  { id: 'fact:append#0', text: 'Same fact.' },
  { id: 'fact:append#1', text: 'Same fact.', removable: true },
  { id: 'run-append', text: 'Change the view.', removable: true },
] as const;
const order = pieces.map((piece) => piece.id);
const moved = [order[3], ...order.slice(0, 3)];
const request: LLMRequest = {
  model: 'synthetic',
  systemPrompt: pieces.map(({ text }) => text).join(separator),
  messages: [{ role: 'user', content: 'Which mark?' }],
  tools: [{ name: 'look', description: 'Inspect the mark', inputSchema: { type: 'object' } }],
  temperature: 0.1,
  maxTokens: 80,
};
function answer(req: LLMRequest): LLMResponse {
  return {
    content: req.systemPrompt?.startsWith('Change') ? 'pointed' : 'asked',
    toolCalls: [],
    stopReason: 'end_turn',
    usage: { input: 0, output: 0 },
  };
}

function fixture(
  method: 'complete' | 'stream' = 'complete',
  input = request,
  signal?: AbortSignal,
) {
  const seen: LLMRequest[] = [];
  const adapter: LLMProvider = {
    name: 'offline',
    complete: vi.fn(async function (this: LLMProvider, req: LLMRequest) {
      expect(this).toBe(adapter);
      seen.push(req);
      return answer(req);
    }),
    stream: vi.fn(async function* (this: LLMProvider, req: LLMRequest) {
      expect(this).toBe(adapter);
      seen.push(req);
      yield { done: true, content: '', tokenIndex: 0, response: answer(req) };
    }),
  };
  const replay = () =>
    createCapturedRequestReplay({
      method,
      adapter,
      requestJson: JSON.stringify(input),
      systemPieces: pieces,
      separator,
      signal,
    });
  return { adapter, replay, seen };
}

const arms = [
  { id: 'last', systemOrder: order },
  { id: 'first', systemOrder: moved },
];
const compare = (runner: ArmRunner) =>
  compareStrategyArms({
    runner,
    arms,
    samples: 3,
    originalAnswer: 'asked',
    embedder: mockEmbedder(),
    answerChanged: (a, b) => a !== b,
  });

describe('captured request replay', () => {
  it.each(['complete', 'stream'] as const)(
    'checks all repetitions with %s, preserving exact untouched bytes',
    async (method) => {
      const { replay, seen, adapter } = fixture(method);
      const result = await compare(replay().armRunner);
      expect(result.arms.map(({ application }) => application.applied)).toEqual([true, true]);
      expect(result.arms[1].verdict?.verdict).toBe('confirmed');
      expect(seen.slice(0, 3).map((req) => JSON.stringify(req))).toEqual(
        Array(3).fill(JSON.stringify(request)),
      );
      const changed = {
        ...request,
        systemPrompt: [pieces[3], ...pieces.slice(0, 3)].map(({ text }) => text).join(separator),
      };
      expect(seen.slice(3)).toEqual([changed, changed, changed]);
      expect(adapter[method === 'stream' ? 'complete' : 'stream']).not.toHaveBeenCalled();
      expect(JSON.stringify(result)).not.toContain(pieces[0].text);
    },
  );

  it.each([
    'plain result',
    'same result twice',
    'foreign capture',
    'wrong order',
    'wrong repetition',
  ] as const)('withholds causal verdict for %s', async (failure) => {
    const { replay } = fixture('complete');
    const one = replay().armRunner;
    const two = replay().armRunner;
    const first = await one(arms[1], { seed: 0 });
    const result = await compare(async (arm, repetition) => {
      if (arm.id === 'last' || repetition.seed === 0) return one(arm, repetition);
      if (failure === 'plain result')
        return { output: 'pointed', manifest: { llm: { model: 'synthetic' } } };
      if (failure === 'same result twice') return first;
      if (failure === 'foreign capture') return two(arm, repetition);
      if (failure === 'wrong repetition') return one(arm, { seed: 99 });
      return one(arms[0], repetition);
    });
    expect(result.arms[1].application).toMatchObject({ applied: false });
    expect(result.arms[1].verdict?.verdict).toBe('inconclusive');
  });

  it.each(['complete', 'stream'] as const)(
    'withholds a second study verdict when it reuses six %s results and makes no new dispatch',
    async (method) => {
      const { replay, seen } = fixture(method);
      const inner = replay().armRunner;
      const results = new Map<string, Awaited<ReturnType<ArmRunner>>>();
      const first = await compare(async (arm, rep) => {
        const value = await inner(arm, rep);
        results.set(`${arm.id}:${rep.seed}`, value);
        return value;
      });
      expect(first.arms[1].verdict?.verdict).toBe('confirmed');
      expect(seen).toHaveLength(6);
      const second = await compare(async (arm, rep) => results.get(`${arm.id}:${rep.seed}`)!);
      expect(seen).toHaveLength(6);
      expect(second.arms.map((arm) => arm.application.applied)).toEqual([false, false]);
      expect(second.arms[1].verdict?.verdict).toBe('inconclusive');
      const third = await compare(inner);
      expect(seen).toHaveLength(12);
      expect(third.arms[1].verdict?.verdict).toBe('confirmed');
    },
  );

  it.each(['complete', 'stream'] as const)(
    'pins all arm declarations before the first %s dispatch',
    async (method) => {
      const { replay, seen } = fixture(method);
      const inner = replay().armRunner;
      const moving = [...moved];
      const omitted: string[] = [];
      const facets = { model: request.model };
      const candidate: StrategyArm = {
        id: 'first',
        systemOrder: moving,
        systemPieceRemoval: { kind: 'system-piece', excludeSystemPieceIds: omitted },
        facets,
      };
      const result = await compareStrategyArms({
        arms: [arms[0], candidate],
        samples: 3,
        originalAnswer: 'asked',
        embedder: mockEmbedder(),
        answerChanged: (a, b) => a !== b,
        runner: async (arm, rep) => {
          const value = await inner(arm, rep);
          if (arm.id === 'last' && rep.seed === 0) {
            moving.splice(0, moving.length, order[1], moved[0], order[0], order[2]);
          }
          if (arm.id === 'first' && rep.seed === 0) {
            moving.splice(0, moving.length, order[2], moved[0], order[0], order[1]);
          }
          if (arm.id === 'first' && rep.seed === 1) {
            Object.assign(candidate, { id: 'replaced' });
            omitted.push(order[0]);
            moving.splice(2, 1);
            facets.model = 'foreign';
          }
          return value;
        },
      });
      const systems = seen.slice(3).map((req) => req.systemPrompt);
      const fixed = [pieces[3], ...pieces.slice(0, 3)].map(({ text }) => text).join(separator);
      expect(systems).toEqual([fixed, fixed, fixed]);
      expect(result.arms[1]).toMatchObject({
        armId: 'first',
        application: { applied: true },
        verdict: { verdict: 'confirmed' },
      });
    },
  );

  it('allows only one dispatch on an issued repetition and retires the ticket on return', async () => {
    const { replay, seen } = fixture();
    const inner = replay().armRunner;
    let saved: Parameters<ArmRunner>[1] | undefined;
    const result = await compare(async (arm, rep) => {
      const record = await inner(arm, rep);
      await expect(inner(arm, rep)).rejects.toThrow('repetition is spent or closed');
      saved = rep;
      return record;
    });
    expect(result.arms[1].verdict?.verdict).toBe('confirmed');
    if (saved === undefined) throw new Error('Expected a completed repetition');
    await expect(inner(arms[1], saved)).rejects.toThrow('repetition is spent or closed');
    expect(seen).toHaveLength(6);
  });

  it('reports a reordered incumbent as missing an unchanged control', async () => {
    const { replay, seen } = fixture();
    const result = await compareStrategyArms({
      arms: [
        { id: 'reverse-base', systemOrder: moved },
        { id: 'other', systemOrder: [order[1], order[0], order[2], order[3]] },
      ],
      runner: replay().armRunner,
      samples: 3,
      originalAnswer: 'pointed',
      embedder: mockEmbedder(),
      answerChanged: (a, b) => a !== b,
    });
    expect(seen).toHaveLength(6);
    expect(seen.some((req) => JSON.stringify(req) === JSON.stringify(request))).toBe(false);
    expect(result.arms[0].application.mismatches).toContainEqual({
      facet: 'baselineRequest',
      declared: 'unchanged captured request on every baseline repetition',
    });
    expect(result.arms[1].verdict?.verdict).toBe('inconclusive');
  });

  it.each(['complete', 'stream'] as const)(
    'requires model evidence on both %s arms even when the challenger is listed first',
    async (method) => {
      for (const wrong of ['last', 'first', undefined]) {
        const { replay, seen } = fixture(method);
        const cases = [...arms].reverse().map((arm) => ({
          ...arm,
          facets: { model: arm.id === wrong ? 'foreign' : request.model },
        }));
        const result = await compareStrategyArms({
          arms: cases,
          baselineArmId: 'last',
          runner: replay().armRunner,
          samples: 3,
          originalAnswer: 'asked',
          embedder: mockEmbedder(),
          answerChanged: (a, b) => a !== b,
        });
        const [challenger, control] = result.arms;
        expect(result.baselineStable).toBe(true);
        expect(challenger.verdict?.verdict).toBe(
          wrong === undefined ? 'confirmed' : 'inconclusive',
        );
        for (const row of [challenger, control]) {
          const matches = row.armId !== wrong;
          expect(row.application).toMatchObject({
            manifestsSeen: 3,
            applied: matches,
            evidence: matches ? 'verified' : 'contradicted',
            repetitions: Array(3).fill(matches ? 'matched' : 'contradicted'),
          });
        }
        expect(seen).toHaveLength(6);
      }
    },
  );

  it.each(['complete', 'stream'] as const)(
    'refuses a missing protected occurrence before planning or dispatch through %s',
    async (method) => {
      const { replay, seen } = fixture(method);
      const runner = replay().armRunner;
      const beforeRun = vi.fn(() => true);
      const sparse = moved.slice();
      // The protected occurrence moves to slot two. map/some skip a hole there.
      delete sparse[2];
      const challenger = { id: 'incomplete', systemOrder: sparse };
      const cases = [arms[0], challenger];
      expect(() => planAblationRuns({ kind: 'arms', arms: cases })).toThrow(/systemOrder/);
      await expect(
        compareStrategyArms({
          arms: cases,
          runner,
          beforeRun,
          embedder: mockEmbedder(),
          answerChanged: (a, b) => a !== b,
        }),
      ).rejects.toThrow(/systemOrder/);
      expect(beforeRun).not.toHaveBeenCalled();
      expect(seen).toHaveLength(0);
    },
  );

  it.each(['complete', 'stream'] as const)(
    'also checks the direct replay runner and capture layout for gaps through %s',
    async (method) => {
      const { adapter, replay, seen } = fixture(method);
      const runner = replay().armRunner;
      for (const index of [0, 2, 3]) {
        const sparse = moved.slice();
        delete sparse[index];
        await expect(
          runner({ id: 'incomplete', systemOrder: sparse }, { seed: 0 }),
        ).rejects.toThrow(/systemOrder/);
      }
      const layout = pieces.slice();
      delete layout[1];
      expect(() =>
        createCapturedRequestReplay({
          method,
          adapter,
          separator,
          systemPieces: layout,
          requestJson: JSON.stringify({
            ...request,
            systemPrompt: layout.map((p) => p.text).join(separator),
          }),
        }),
      ).toThrow(/systemPieces/);
      expect(seen).toHaveLength(0);
      await runner(arms[1], { seed: 1 });
      expect(seen).toHaveLength(1);
      expect(seen[0].systemPrompt).toBe(
        [pieces[3], ...pieces.slice(0, 3)].map((p) => p.text).join(separator),
      );
    },
  );

  it('cannot infer an ordered arm from manifests alone', () => {
    const arm = { ...arms[0], facets: { model: request.model } };
    const manifest = { llm: { model: request.model } };
    expect(matchArm([arm], manifest)).toBeUndefined();
    expect(checkArmApplication(arm, [manifest, manifest])).toMatchObject({
      evidence: 'unverifiable',
      applied: false,
      repetitions: ['unverifiable', 'unverifiable'],
    });
  });

  it('rejects unknown nested, hidden, and ordinary facet keys and repeated IDs before spending', async () => {
    const { replay, seen } = fixture();
    const run = vi.fn(replay().armRunner);
    const beforeRun = vi.fn(() => true);
    const hidden = Object.defineProperty({}, 'opaque', { value: 'unexpected' });
    const cases = [
      [{ ...arms[0], facets: { madeUp: true } }, arms[1]],
      [arms[0], { ...arms[1], facets: { memory: { madeUp: true } } }],
      [arms[0], { ...arms[1], facets: hidden }],
      [arms[0], { ...arms[1], id: arms[0].id }],
    ] as unknown as StrategyArm[][];
    for (const [index, bad] of cases.entries()) {
      await expect(
        compareStrategyArms({
          arms: bad,
          runner: run,
          beforeRun,
          samples: 3,
          embedder: mockEmbedder(),
        }),
      ).rejects.toThrow(index < 3 ? /facet/i : /share the id/i);
    }
    expect(run).not.toHaveBeenCalled();
    expect(beforeRun).not.toHaveBeenCalled();
    expect(seen).toHaveLength(0);
  });

  it('charges admitted runner invocations against the pinned plan and refuses before dispatch', async () => {
    const mutable = [...arms].reverse();
    const { replay, seen } = fixture();
    const plan = planAblationRuns({
      kind: 'arms',
      arms: mutable,
      baselineArmId: 'last',
      samples: 3,
    });
    expect(plan).toEqual({ kind: 'exact', runs: 6 });
    const inner = replay().armRunner;
    const budget = vi.fn(({ runsUsed }: PendingAblationRun) => {
      if (runsUsed === 0) mutable.pop();
      return runsUsed < 4;
    });
    await expect(
      compareStrategyArms({
        arms: mutable,
        baselineArmId: 'last',
        runner: async (arm, run) => {
          const admission = budget.mock.calls[seen.length][0];
          expect(run).toEqual({ rep: admission.rep, seed: admission.rep });
          return inner(arm, run);
        },
        beforeRun: budget,
        maxRuns: plan.runs,
        samples: 3,
        embedder: mockEmbedder(),
      }),
    ).rejects.toMatchObject({ reason: 'refused', runsUsed: 4 });
    expect(seen).toHaveLength(4);
    expect(budget.mock.calls.map(([input]) => input.runsUsed)).toEqual([0, 1, 2, 3, 4]);
  });

  it('requires baseline evidence too', async () => {
    const { replay } = fixture();
    const run = replay().armRunner;
    const result = await compare((arm, rep) =>
      arm.id === 'last' && rep.seed === 2 ? Promise.resolve('asked') : run(arm, rep),
    );
    expect(result.arms[0].application).toMatchObject({
      applied: false,
      evidence: 'partial',
      repetitions: ['matched', 'matched', 'absent'],
    });
    expect(result.arms[1].application.applied).toBe(true);
    expect(result.arms[1].verdict?.verdict).toBe('inconclusive');
  });

  it('removes base, exact append and one repeat while preserving unrelated text', async () => {
    const { replay, seen } = fixture();
    await replay().ablationRunner(
      [
        { kind: 'system-piece', excludeSystemPieceIds: ['base', 'run-append', 'fact:append#1'] },
        { kind: 'tool', ignoredTools: ['look'] },
      ],
      { seed: 0 },
    );
    expect(seen).toEqual([{ ...request, systemPrompt: 'Same fact.', tools: [] }]);
  });

  it('refuses unreadable evidence, protected pieces, and marker changes before dispatch', async () => {
    const bad = fixture('complete', { ...request, systemPrompt: 'other text' });
    expect(() => bad.replay()).toThrow('reconstruction differs');
    expect(bad.seen).toHaveLength(0);
    const ordinary = fixture();
    const remove = (id: string) =>
      ordinary
        .replay()
        .ablationRunner([{ kind: 'system-piece', excludeSystemPieceIds: [id] }], { seed: 0 });
    await expect(remove('fact:append#0')).rejects.toThrow('unknown or protected');
    await expect(remove('missing')).rejects.toThrow('unknown or protected');
    const marked = fixture('complete', {
      ...request,
      cacheMarkers: [{ target: 'system', index: 0 }] as never,
    });
    await expect(marked.replay().armRunner(arms[1], { seed: 0 })).rejects.toThrow('cache markers');
    expect(marked.seen).toHaveLength(0);
    expect(ordinary.seen).toHaveLength(0);
  });

  it('refuses forced removals and never falls back from an incomplete stream', async () => {
    const forced = fixture('complete', { ...request, toolChoice: { type: 'tool', name: 'look' } });
    await expect(
      forced.replay().ablationRunner([{ kind: 'tool', ignoredTools: ['look'] }], { seed: 0 }),
    ).rejects.toThrow('missing, ambiguous or forced');
    expect(forced.seen).toHaveLength(0);

    const complete = vi.fn();
    const replay = createCapturedRequestReplay({
      adapter: {
        name: 'incomplete',
        complete,
        stream: async function* () {
          yield { content: '', done: true, tokenIndex: 1 };
        },
      },
      method: 'stream',
      requestJson: JSON.stringify(request),
      separator,
      systemPieces: pieces,
    });
    await expect(replay.ablationRunner([], { seed: 0 })).rejects.toThrow('authoritative response');
    expect(complete).not.toHaveBeenCalled();
  });

  it('refuses preserved provider replay before dispatch', () => {
    const replay = fixture('complete', {
      ...request,
      messages: [{ role: 'assistant', content: 'prior', replay: {} as never }],
    });
    expect(() => replay.replay()).toThrow('preserved reasoning');
    expect(replay.seen).toHaveLength(0);
  });

  it('refuses before dispatch on cancellation', async () => {
    const { replay, seen } = fixture('complete', request, AbortSignal.abort(new Error('stop')));
    await expect(replay().ablationRunner([], { seed: 0 })).rejects.toThrow('stop');
    expect(seen).toHaveLength(0);
  });
});
