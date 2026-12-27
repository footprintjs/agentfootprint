/**
 * A composed agent that ENDS on a terminal verdict fails the composition.
 *
 * An agent ends some runs on a record in its state instead of a throw — a
 * reliability fail-fast, a policy halt, a denied message (input or output), an
 * answer-validation refusal, an evidence-rails refusal — and only its own run
 * boundary (`Agent · finalizeResult`) raises the typed error. A composition
 * mounts the agent's CHART, so that boundary never runs: until this was fixed
 * the composition carried on as if the child had answered (`''`, the decider's
 * `'final'`, or the refused answer itself) — a silent wrong answer.
 *
 * The rule pinned here, for every verdict × every composition × all three
 * reactModes: the composition ends exactly as the standalone agent does. Where
 * a composition hands a child's error on as it is (Sequence, workflow,
 * Conditional, Loop) it raises the SAME error — class, message and payload —
 * and nothing after the child runs. Independent runs mint distinct batch addresses;
 * the comparison keeps their relationships and positions. Where a composition reports failed children itself
 * (Parallel's merge, graph's level join) it reports this child failed with the
 * standalone error's message.
 */
import { describe, expect, it } from 'vitest';
import { normalizeCallOccurrences } from '../helpers/normalizeCallOccurrences.js';
import {
  Agent,
  Conditional,
  LLMCall,
  Loop,
  Parallel,
  Sequence,
  defineTool,
  deny,
  graph,
  isPaused,
  pauseHere,
  workflow,
  type LLMProvider,
} from '../../src/index.js';
import { mock } from '../../src/llm-providers.js';
import { callTraceTool, traceToolpack } from '../../src/observe.js';

const MODES = ['classic', 'dynamic', 'dynamic-grouped'] as const;
type Mode = (typeof MODES)[number];

const lookup = defineTool({
  name: 'lookup',
  description: 'look it up',
  inputSchema: { type: 'object', properties: {} },
  execute: () => 'value 42',
});
const lookupWithSignIn = defineTool({
  name: 'lookup',
  description: 'look it up',
  inputSchema: { type: 'object', properties: {} },
  needs: { credential: 'bank' },
  execute: () => 'value 42',
});

/** Every way an agent's run can end on a record its boundary raises. */
const VERDICTS: Readonly<Record<string, (mode: Mode) => Agent>> = {
  ...Object.fromEntries(
    (['blocked', 'unknown'] as const).map((outcome) => [
      `provider intervention ${outcome}`,
      (mode: Mode) =>
        Agent.create({
          provider: mock({
            replies: [
              {
                content: 'UNUSABLE_RESPONSE',
                intervention: {
                  outcome,
                  code: 'guardrail_intervened',
                  filters: [],
                },
              },
            ],
          }),
          model: 'mock',
          reactMode: mode,
        }).build(),
    ]),
  ),
  'reliability fail-fast': (mode) =>
    Agent.create({
      provider: {
        name: 'upstream-failing',
        complete: async () => {
          throw new Error('upstream 500');
        },
      },
      model: 'mock',
      reactMode: mode,
    })
      .reliability({ postDecide: [{ when: () => true, then: 'fail-fast', kind: 'composed-stop' }] })
      .build(),
  'policy halt': (mode) =>
    Agent.create({
      provider: mock({
        replies: [{ toolCalls: [{ id: 't1', name: 'lookup', args: {} }] }, { content: 'done' }],
      }),
      model: 'mock',
      reactMode: mode,
      permissionChecker: { name: 'halter', check: () => ({ result: 'halt', reason: 'test-stop' }) },
    })
      .tool(lookup)
      .build(),
  'missing sign-in': (mode) =>
    Agent.create({
      provider: mock({
        replies: [{ toolCalls: [{ id: 't1', name: 'lookup', args: {} }] }, { content: 'done' }],
      }),
      model: 'mock',
      reactMode: mode,
      onAuthorizationRequired: 'tell-model',
      credentials: {
        name: 'vault',
        getCredential: async () => ({
          status: 'authorization-required',
          authorizationUrl: 'https://bank.example/authorize',
          sessionId: 's1',
        }),
      },
    })
      .tool(lookupWithSignIn)
      .build(),
  'message denied at input': (mode) =>
    Agent.create({ provider: mock({ reply: 'hi' }), model: 'mock', reactMode: mode })
      .act({ input: [{ name: 'gate', onMessage: () => deny('no input') }] })
      .build(),
  'message denied at output': (mode) =>
    Agent.create({ provider: mock({ reply: 'secret' }), model: 'mock', reactMode: mode })
      .act({ output: [{ name: 'gate', onMessage: () => deny('no output') }] })
      .build(),
  'answer validation refused': (mode) =>
    Agent.create({ provider: mock({ reply: '{"count":1}' }), model: 'mock', reactMode: mode })
      .outputSchema({ parse: (value: unknown) => value })
      .answerValidation({
        id: 'count',
        version: '1',
        mode: 'enforce',
        validate: () => ({ checks: [{ id: 'count', disposition: 'checked-fail' }] }),
      })
      .build(),
  'evidence rails refused': (mode) =>
    Agent.create({
      provider: mock({
        replies: [
          {
            content: '',
            toolCalls: [{ id: 't1', name: 'lookup', args: {} }],
            stopReason: 'tool_use',
          },
          { content: 'The port is ZZZ-999 with id 0xdeadbe.' },
          { content: 'The port is ZZZ-999 with id 0xdeadbe.' },
        ],
      }),
      model: 'mock',
      reactMode: mode,
      maxIterations: 8,
    })
      .tool(lookup)
      .namesAndNumbersFromEvidence({ posture: 'rails' })
      .build(),
};

/**
 * A child that counts its runs, keeps the message it was handed, and answers
 * `hello` — what the agent is handed when it runs after it.
 */
function probe(): {
  readonly runner: LLMCall;
  readonly calls: () => number;
  readonly handed: () => string | undefined;
} {
  let calls = 0;
  let handed: string | undefined;
  const provider: LLMProvider = {
    name: 'probe',
    complete: async (request) => {
      calls += 1;
      const last = request.messages[request.messages.length - 1];
      handed = typeof last?.content === 'string' ? last.content : undefined;
      return {
        content: 'hello',
        toolCalls: [],
        usage: { input: 1, output: 1 },
        stopReason: 'end_turn',
      };
    },
  };
  return {
    runner: LLMCall.create({ provider, model: 'mock' }).system('s').build(),
    calls: () => calls,
    handed: () => handed,
  };
}

/**
 * Runs that END ON AN ANSWER — the false positive's ground: a validated answer
 * leaves its chart as BreakFinal's `{ finalContent, answerValidationCommitted }`
 * and was read as the agent's state.
 */
const DELIVERED: Readonly<Record<string, (mode: Mode) => Agent>> = {
  'validated answer (enforce, passed)': (mode) =>
    Agent.create({ provider: mock({ reply: '{"n":1}' }), model: 'mock', reactMode: mode })
      .outputSchema({ parse: (value: unknown) => value })
      .answerValidation({
        id: 'n',
        version: '1',
        mode: 'enforce',
        validate: () => ({ checks: [{ id: 'n', disposition: 'checked-pass' }] }),
      })
      .build(),
  'validated answer (observe, check failed)': (mode) =>
    Agent.create({ provider: mock({ reply: '{"n":1}' }), model: 'mock', reactMode: mode })
      .outputSchema({ parse: (value: unknown) => value })
      .answerValidation({
        id: 'n',
        version: '1',
        mode: 'observe',
        validate: () => ({ checks: [{ id: 'n', disposition: 'checked-fail' }] }),
      })
      .build(),
  'evidence rails, grounded answer': (mode) =>
    Agent.create({
      // Looks the value up, then answers with it — on every run (a Loop reruns it).
      provider: {
        name: 'grounded',
        complete: async (request) =>
          request.messages[request.messages.length - 1]?.role === 'tool'
            ? {
                content: 'The value is 42.',
                toolCalls: [],
                usage: { input: 1, output: 1 },
                stopReason: 'end_turn',
              }
            : {
                content: '',
                toolCalls: [{ id: 't1', name: 'lookup', args: {} }],
                usage: { input: 1, output: 1 },
                stopReason: 'tool_use',
              },
      },
      model: 'mock',
      reactMode: mode,
      maxIterations: 8,
    })
      .tool(lookup)
      .namesAndNumbersFromEvidence({ posture: 'rails' })
      .build(),
};

/** What a caller can read off the error: class, message and every own field but the snapshot. */
function shapeOf(error: unknown) {
  if (!(error instanceof Error)) return { thrown: typeof error };
  const fields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(error)) {
    if (key === 'snapshot') continue;
    fields[key] = value instanceof Error ? { name: value.name, message: value.message } : value;
  }
  return { errorClass: error.constructor.name, message: error.message, fields };
}

async function rejection(run: Promise<unknown>): Promise<unknown> {
  return run.then(
    (returned) => ({ resolvedWith: returned }),
    (error: unknown) => error,
  );
}

interface Composition {
  readonly run: () => Promise<unknown>;
  /** Children after the agent, which must never run. */
  readonly later: readonly (() => number)[];
}

const PASS_THROUGH: Readonly<Record<string, (agent: Agent) => Composition>> = {
  'Sequence, first step': (agent) => {
    const next = probe();
    const s = Sequence.create().step('a', agent).step('b', next.runner).build();
    return { run: () => s.run({ message: 'hello' }), later: [next.calls] };
  },
  'Sequence, last step': (agent) => {
    const s = Sequence.create().step('a', probe().runner).step('b', agent).build();
    return { run: () => s.run({ message: 'hello' }), later: [] };
  },
  workflow: (agent) => {
    const next = probe();
    const w = workflow(agent, next.runner);
    return { run: () => w.run({ message: 'hello' }), later: [next.calls] };
  },
  Conditional: (agent) => {
    const c = Conditional.create()
      .when('agent', () => true, agent)
      .otherwise('other', probe().runner)
      .build();
    return { run: () => c.run({ message: 'hello' }), later: [] };
  },
  Loop: (agent) => {
    const l = Loop.create().repeat(agent).times(3).build();
    return { run: () => l.run({ message: 'hello' }), later: [] };
  },
};

describe('a composed agent that ends on an answer hands the answer on', () => {
  for (const [delivered, make] of Object.entries(DELIVERED)) {
    for (const mode of MODES) {
      it(`${delivered} (${mode}): every composition carries the standalone answer`, async () => {
        const answer = await make(mode).run('hello');
        expect(typeof answer).toBe('string');

        const last = Sequence.create().step('a', probe().runner).step('b', make(mode)).build();
        expect(await last.run({ message: 'hello' })).toBe(answer);
        const first = probe();
        await Sequence.create()
          .step('a', make(mode))
          .step('b', first.runner)
          .build()
          .run({ message: 'hello' });
        expect(first.handed()).toBe(answer);
        const next = probe();
        await workflow(make(mode), next.runner).run({ message: 'hello' });
        expect(next.handed()).toBe(answer);
        const conditional = Conditional.create()
          .when('agent', () => true, make(mode))
          .otherwise('other', probe().runner)
          .build();
        expect(await conditional.run({ message: 'hello' })).toBe(answer);
        expect(
          await Loop.create().repeat(make(mode)).times(2).build().run({ message: 'hello' }),
        ).toBe(answer);
        const parallel = Parallel.create()
          .branch('agent', make(mode))
          .branch('other', probe().runner)
          .mergeWithFn((results) => JSON.stringify(results))
          .build();
        expect(JSON.parse(String(await parallel.run({ message: 'hello' })))).toEqual({
          agent: answer,
          other: 'hello',
        });
        const after = probe();
        const g = graph({
          id: 'g',
          nodes: [
            { id: 'agent', runner: make(mode) },
            { id: 'next', runner: after.runner },
          ],
          edges: [{ from: 'agent', to: 'next' }],
        });
        expect(await g.run({ message: 'hello' })).toMatchObject({ agent: answer });
        expect(after.handed()).toBe(answer);
      });
    }
  }
});

describe('a cancelled run inside a composition stays cancelled', () => {
  for (const mode of MODES) {
    it(`no retry, no reliability event, one call (${mode})`, async () => {
      for (const compose of [
        (agent: Agent) => Sequence.create().step('a', agent).step('b', probe().runner).build(),
        (agent: Agent) =>
          Parallel.create()
            .branch('a', agent)
            .branch('b', probe().runner)
            .mergeWithFn((results) => JSON.stringify(results))
            .build(),
        (agent: Agent) => Loop.create().repeat(agent).times(3).build(),
      ]) {
        const controller = new AbortController();
        let calls = 0;
        const agent = Agent.create({
          provider: {
            name: 'cancelling',
            complete: async () => {
              calls += 1;
              controller.abort();
              const error = new Error('The operation was aborted');
              error.name = 'AbortError';
              throw error;
            },
          },
          model: 'mock',
          reactMode: mode,
        })
          .reliability({
            postDecide: [{ when: (s) => s.error !== undefined, then: 'retry', kind: 'r' }],
          })
          .build();
        const composition = compose(agent);
        const events: string[] = [];
        composition.on('*', (e: { type: string }) => {
          if (e.type.startsWith('agentfootprint.reliability.')) events.push(e.type);
        });
        const error = await composition
          .run({ message: 'hello' }, { signal: controller.signal })
          .then(
            () => undefined,
            (e: unknown) => e,
          );
        expect((error as Error | undefined)?.name).toBe('AbortError');
        expect(events).toEqual([]);
        // Settle anything the loop would still run in the background.
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(calls).toBe(1);
      }
    });
  }
});

describe('a composed agent that ends on a terminal verdict fails the composition', () => {
  for (const [verdict, make] of Object.entries(VERDICTS)) {
    for (const mode of MODES) {
      describe(`${verdict} (${mode})`, () => {
        for (const [name, compose] of Object.entries(PASS_THROUGH)) {
          it(`${name} raises the standalone error`, async () => {
            const standalone = shapeOf(await rejection(make(mode).run('hello')));
            expect(standalone).toHaveProperty('errorClass');
            const composition = compose(make(mode));
            expect(normalizeCallOccurrences(shapeOf(await rejection(composition.run())))).toEqual(
              normalizeCallOccurrences(standalone),
            );
            for (const calls of composition.later) expect(calls()).toBe(0);
          });
        }

        it('Parallel reports the branch failed with the standalone message', async () => {
          const standalone = shapeOf(await rejection(make(mode).run('hello')));
          const strict = Parallel.create()
            .branch('agent', make(mode))
            .branch('other', probe().runner)
            .mergeWithFn((results) => JSON.stringify(results))
            .build();
          const failure = shapeOf(await rejection(strict.run({ message: 'hello' })));
          expect(failure.message).toContain(`agent: ${standalone.message}`);

          const tolerant = Parallel.create()
            .branch('agent', make(mode))
            .branch('other', probe().runner)
            .mergeOutcomesWithFn((outcomes) => JSON.stringify(outcomes))
            .build();
          const outcomes = JSON.parse(String(await tolerant.run({ message: 'hello' }))) as Record<
            string,
            unknown
          >;
          expect(outcomes.agent).toEqual({ ok: false, error: standalone.message });
          expect(outcomes.other).toEqual({ ok: true, value: 'hello' });
        });

        it('graph reports the node failed with the standalone message', async () => {
          const standalone = shapeOf(await rejection(make(mode).run('hello')));
          const next = probe();
          const g = graph({
            id: 'g',
            nodes: [
              { id: 'agent', runner: make(mode) },
              { id: 'next', runner: next.runner },
            ],
            edges: [{ from: 'agent', to: 'next' }],
          });
          const failure = shapeOf(await rejection(g.run({ message: 'hello' })));
          expect(failure.message).toContain(String(standalone.message));
          expect(failure.message).toContain("'agent'");
          expect(next.calls()).toBe(0);
        });
      });
    }
  }
});

/** Asks a person, and ends on a denied message once it was answered. */
const asksThenRefused = () =>
  Agent.create({
    provider: mock({
      replies: [{ toolCalls: [{ id: 't1', name: 'ask', args: {} }] }, { content: 'secret' }],
    }),
    model: 'mock',
  })
    .tool(
      defineTool({
        name: 'ask',
        description: 'ask a person',
        inputSchema: { type: 'object', properties: {} },
        execute: () => pauseHere({ question: 'go on?' }),
      }),
    )
    .act({ output: [{ name: 'gate', onMessage: () => deny('no output') }] })
    .build();

/**
 * An engine decides for itself what a mapper's throw does: FootPrintJS 16 ends a
 * linear run there, an earlier one goes on. So a graph never throws to report a
 * node that ended on a verdict: the level join runs, names the node and closes
 * the graph — run directly or mounted, alone in its level or not.
 */
describe('a graph node that ends on a verdict is named, and the graph is closed', () => {
  const refused = () => VERDICTS['message denied at output']!('classic');
  const REASON = "graph 'g': node 'agent' failed: Message denied at 'output' by 'gate': no output";
  const graphOf = (...others: readonly string[]) =>
    graph({
      id: 'g',
      nodes: [
        { id: 'agent', runner: refused() },
        ...others.map((id) => ({ id, runner: probe().runner })),
      ],
      edges: [],
    });

  /** The enter and exit events of the graph, in order. */
  function marksOf(runner: { on: (type: '*', listener: (event: never) => void) => unknown }) {
    const marks: string[] = [];
    runner.on('*', (event: { type: string; payload: { id?: string; status?: string } }) => {
      if (event.payload.id !== 'g') return;
      if (event.type === 'agentfootprint.composition.enter') marks.push('enter');
      if (event.type === 'agentfootprint.composition.exit') {
        marks.push(`exit ${String(event.payload.status)}`);
      }
    });
    return marks;
  }

  for (const [place, make] of [
    ['alone in its level', () => graphOf()],
    ['beside another node', () => graphOf('other')],
    [
      'mounted in a Sequence',
      () =>
        Sequence.create()
          .step('graph', graphOf() as never)
          .build(),
    ],
  ] as const) {
    it(place, async () => {
      const runner = make();
      const marks = marksOf(runner as never);
      const error = await rejection(runner.run({ message: 'hello' }));
      expect((error as Error).message).toBe(REASON);
      expect(marks).toEqual(['enter', 'exit err']);
    });
  }

  // A throw in a fork would reach the outer composition first, without the names.
  for (const [place, others] of [
    ['alone in its level', []],
    ['beside another node', ['other']],
  ] as const) {
    it(`mounted in a tolerant Parallel, ${place}`, async () => {
      const runner = Parallel.create()
        .branch('graph', graphOf(...others) as never)
        .branch('other', probe().runner)
        .mergeOutcomesWithFn((outcomes) => JSON.stringify(outcomes))
        .build();
      const marks = marksOf(runner as never);
      expect(JSON.parse(String(await runner.run({ message: 'hello' })))).toEqual({
        graph: { ok: false, error: REASON },
        other: { ok: true, value: 'hello' },
      });
      expect(marks).toEqual(['enter', 'exit err']);
    });
  }

  // A resumed node no longer runs inside its fork, so nothing would contain a throw.
  it('beside another node, after it paused and was resumed', async () => {
    const runner = graph({
      id: 'g',
      nodes: [
        { id: 'agent', runner: asksThenRefused() },
        { id: 'other', runner: probe().runner },
      ],
      edges: [],
    });
    const marks = marksOf(runner as never);
    const paused = await runner.run({ message: 'hello' });
    if (!isPaused(paused)) throw new Error('the graph did not pause');
    const error = await rejection(runner.resume(paused.checkpoint, 'yes'));
    expect((error as Error).message).toBe(REASON);
    expect(marks).toEqual(['enter', 'exit err']);
  });
});

/**
 * The same rule for a `Parallel`: its merge reports a refused branch. A throw out
 * of the branch would also fire an engine error on FootPrintJS 16 and later, and
 * every composition around this one would hear the bare reason first.
 */
describe('a Parallel branch that ends on a verdict is reported by the merge alone', () => {
  const refused = () => VERDICTS['message denied at output']!('classic');
  const REASON = "Message denied at 'output' by 'gate': no output";
  const NAMED = `Parallel 'inner': 1 branch(es) failed:\n  agent: ${REASON}`;
  const strict = () =>
    Parallel.create({ id: 'inner' })
      .branch('agent', refused())
      .branch('other', probe().runner)
      .mergeWithFn((results) => JSON.stringify(results))
      .build();
  const tolerant = (branch: { getSpec: Agent['getSpec'] }) =>
    Parallel.create({ id: 'outer' })
      .branch('branch', branch as never)
      .branch('other', probe().runner)
      .mergeOutcomesWithFn((outcomes) => JSON.stringify(outcomes))
      .build();
  const outcomesOf = async (answer: Promise<unknown>) =>
    JSON.parse(String(await answer)) as Record<string, { ok: boolean; error?: string }>;

  it('a strict one inside a tolerant one keeps its name in the reason', async () => {
    const outcomes = await outcomesOf(tolerant(strict()).run({ message: 'hello' }));
    expect(outcomes.branch!.ok).toBe(false);
    expect(outcomes.branch!.error).toContain(NAMED);
  });

  for (const [place, others] of [
    ['alone in its level', []],
    ['beside another node', ['other']],
  ] as const) {
    it(`a strict one as a graph node, ${place}, is named with its graph`, async () => {
      const g = graph({
        id: 'g',
        nodes: [
          { id: 'fork', runner: strict() },
          ...others.map((id) => ({ id, runner: probe().runner })),
        ],
        edges: [],
      });
      const error = await rejection(g.run({ message: 'hello' }));
      expect((error as Error).message).toContain(`graph 'g': node 'fork' failed: ${NAMED}`);
    });
  }

  it('a forgiven refusal stays visible in the record of the run', async () => {
    const runner = tolerant(refused());
    await runner.run({ message: 'hello' });
    const pack = traceToolpack({ snapshot: runner.getLastSnapshot()! });
    const overview = await callTraceTool(pack, 'run_overview', {});
    expect(overview).toContain('completed with 1 step error(s)');
    expect(overview).toContain('failedBranches');
    const notes: unknown[] = [];
    JSON.stringify(runner.getLastSnapshot()!.executionTree, (key, value) => {
      if (key === 'failedBranches') notes.push(value);
      return value;
    });
    // The kind of error only: the reason can be text the app hides.
    expect(JSON.stringify(notes)).toContain('branch: MessageDeniedError');
    expect(JSON.stringify(notes)).not.toContain(REASON);
  });

  it('a forgiven refusal keeps a reason the app hides out of the record', async () => {
    const hiding = Agent.create({
      provider: mock({ reply: 'x' }),
      model: 'mock',
      redact: { keys: ['messageDeniedReason', 'middlewareDecisions', 'lastMessageDecision'] },
    })
      .act({ output: [{ name: 'gate', onMessage: () => deny('blocked for SECRET-77') }] })
      .build();
    const runner = tolerant(hiding);
    const outcomes = await outcomesOf(runner.run({ message: 'hello' }));
    expect(outcomes.branch!.error).toContain('SECRET-77'); // the merge itself is told
    const record = JSON.stringify(runner.getLastSnapshot());
    expect(record).toContain('branch: MessageDeniedError');
    expect(record).not.toContain('SECRET-77');
  });

  it('a forgiven refusal is not given as the reason of a later failure', async () => {
    const forgivesThenFails = Sequence.create()
      .step('forgives', tolerant(refused()) as never)
      .step(
        'fails',
        LLMCall.create({
          provider: {
            name: 'down',
            complete: async () => {
              throw new Error('upstream 500');
            },
          },
          model: 'mock',
        }).build(),
      )
      .build();
    const outcomes = await outcomesOf(tolerant(forgivesThenFails).run({ message: 'hello' }));
    expect(outcomes.branch).toEqual({ ok: false, error: 'upstream 500' });
  });

  it('a tolerant merge gets the refused branch after it paused and was resumed', async () => {
    const runner = tolerant(asksThenRefused());
    const paused = await runner.run({ message: 'hello' });
    if (!isPaused(paused)) throw new Error('the Parallel did not pause');
    expect(await outcomesOf(runner.resume(paused.checkpoint, 'yes') as Promise<unknown>)).toEqual({
      branch: { ok: false, error: REASON },
      other: { ok: true, value: 'hello' },
    });
  });
});

/** Absence is how a failed child is found, and every object answers to `toString`. */
describe('a refused child is found when its id is a name every object has', () => {
  const refused = () => VERDICTS['message denied at output']!('classic');
  const REASON = "Message denied at 'output' by 'gate': no output";

  it('graph names the node', async () => {
    const g = graph({ id: 'g', nodes: [{ id: 'toString', runner: refused() }], edges: [] });
    const error = await rejection(g.run({ message: 'hello' }));
    expect((error as Error).message).toBe(`graph 'g': node 'toString' failed: ${REASON}`);
  });

  it('a strict Parallel rejects and names the branch', async () => {
    const strict = Parallel.create()
      .branch('toString', refused())
      .branch('other', probe().runner)
      .mergeWithFn((results) => JSON.stringify(results))
      .build();
    const error = await rejection(strict.run({ message: 'hello' }));
    expect((error as Error).message).toContain(`toString: ${REASON}`);
  });

  it('a tolerant Parallel hands the merge a failed branch', async () => {
    const tolerant = Parallel.create()
      .branch('toString', refused())
      .branch('other', probe().runner)
      .mergeOutcomesWithFn((outcomes) => JSON.stringify(Object.entries(outcomes)))
      .build();
    expect(JSON.parse(String(await tolerant.run({ message: 'hello' })))).toEqual([
      ['toString', { ok: false, error: REASON }],
      ['other', { ok: true, value: 'hello' }],
    ]);
  });
});
