/**
 * Security — a member that told the model "a sign-in is missing" does not let the flow go on.
 *
 * With `onAuthorizationRequired: 'tell-model'` the model reads the refusal and may still answer. By itself the agent
 * then ends with `CredentialConsentRequiredError`. In a flow that answer went to the next step, which paid. Now the
 * flow ends with the same error first. The link is a bearer capability (whoever holds it can finish the sign-in), so
 * only code that reads it off the error gets it: no record, event, recorder or console line has it.
 */
import { inspect } from 'node:util';

import { flowChart, FlowChartExecutor } from 'footprintjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { InMemoryStore, defineMemory } from '../../../src/doors/memory.js';
import { CredentialConsentRequiredError } from '../../../src/identity.js';
import {
  Agent,
  askHuman,
  checkInApproved,
  checkInDeclined,
  Conditional,
  defineTool,
  graph,
  isPaused,
  Loop,
  Parallel,
  Sequence,
  workflow,
  type RunnerPauseOutcome,
} from '../../../src/index.js';

/** The part of the link that makes it a capability. */
const SECRET = 'SECRET_STATE';
const SESSION = 'SESSION-';
const link = (n: number) => `https://bank.example/authorize?state=${SECRET}_${n}`;

/** `signsInAfter`: the person signs in after this many links. */
const newWorld = (signsInAfter = Infinity) => ({ signsInAfter, links: 0, ran: [] as string[] });
type World = ReturnType<typeof newWorld>;
type Step = readonly string[] | 'answer';

/** An agent whose model plays `script`. `look_up` needs a sign-in, `approved` an approval too. */
function agentFor(world: World, script: readonly Step[], options: object = {}, build?: Build) {
  let turn = 0;
  const tool = (name: string, more: object = {}) =>
    defineTool({
      name,
      description: name,
      inputSchema: { type: 'object', properties: {} },
      execute: async () => {
        world.ran.push(name);
        return `${name} is done`;
      },
      ...more,
    } as never);
  const builder = Agent.create({
    provider: {
      name: 'mock',
      complete: async () => {
        const step = script[Math.min(turn, script.length - 1)]!;
        turn += 1;
        const calls = step === 'answer' ? [] : step;
        return {
          content: step === 'answer' ? 'all done' : '',
          toolCalls: calls.map((name, i) => ({ id: `${name}-${turn}-${i}`, name, args: {} })),
          usage: { input: 1, output: 1 },
          stopReason: step === 'answer' ? 'stop' : 'tool_use',
        };
      },
    },
    model: 'mock',
    onAuthorizationRequired: 'tell-model',
    credentials: {
      name: 'vault',
      getCredential: async () => {
        if (world.links >= world.signsInAfter)
          return { status: 'issued', credential: { kind: 'bearer', token: 'T' } };
        world.links += 1;
        return {
          status: 'authorization-required',
          authorizationUrl: link(world.links),
          sessionId: `${SESSION}${world.links}`,
        };
      },
    },
    ...options,
  } as never)
    .system('bot')
    .tool(tool('look_up', { needs: { credential: 'bank' } }))
    .tool(tool('pay'))
    .tool(tool('ask', { execute: async () => askHuman({ question: 'Which one?' }) }))
    .tool(
      tool('approved', {
        needs: { credential: 'bank' },
        checkIn: { gate: 'ask', message: () => 'May I?' },
      }),
    );
  return (build?.(builder) ?? builder).build();
}
type Build = (builder: ReturnType<ReturnType<typeof Agent.create>['system']>) => never;
type Runner = ReturnType<typeof agentFor>;

const blocked = (world: World, options?: object, build?: Build) =>
  agentFor(world, [['look_up'], 'answer'], options, build);
const pays = (world: World) => agentFor(world, [['pay'], 'answer']);
const talks = (world: World) => agentFor(world, ['answer']);
const json = (value: unknown) => JSON.stringify(value);

const parallelOf = (world: World, member: unknown) =>
  Parallel.create()
    .branch('x', member as Runner)
    .branch('y', talks(world))
    .mergeWithFn(json)
    .build();
const then = (first: unknown, next: Runner) =>
  Sequence.create()
    .step('first', first as Runner)
    .step('next', next)
    .build();

/** Every kind of flow, with the member in front of a step that pays. */
const FLOWS: Readonly<Record<string, (world: World, member: Runner) => unknown>> = {
  Sequence: (world, member) => then(member, pays(world)),
  workflow: (world, member) => workflow(member, pays(world)),
  Conditional: (world, member) =>
    then(
      Conditional.create()
        .when('yes', () => true, member)
        .otherwise('no', talks(world))
        .build(),
      pays(world),
    ),
  Loop: (world, member) => then(Loop.create().repeat(member).times(2).build(), pays(world)),
  'Sequence in Sequence': (world, member) =>
    then(Sequence.create().step('inner', member).build(), pays(world)),
  Parallel: (world, member) => then(parallelOf(world, member), pays(world)),
  graph: (world, member) =>
    graph({
      nodes: [
        { id: 'first', runner: member },
        { id: 'next', runner: pays(world) },
      ],
      edges: [{ from: 'first', to: 'next' }],
    }),
  'graph, two at once': (world, member) =>
    graph({
      nodes: [
        { id: 'first', runner: member },
        { id: 'beside', runner: talks(world) },
        { id: 'next', runner: pays(world), join: (up: object) => ({ message: json(up) }) },
      ],
      edges: [
        { from: 'first', to: 'next' },
        { from: 'beside', to: 'next' },
      ],
    } as never),
};

const failureOf = (run: Promise<unknown>) =>
  run.then(
    (value) => expect.fail(`the run went on and answered ${inspect(value)}`),
    (error: unknown) => error as Error,
  );
/** The sign-in error itself, or the one a Parallel or a graph names as its cause. */
const signInOf = (error: Error): CredentialConsentRequiredError =>
  error instanceof CredentialConsentRequiredError ? error : signInOf(error.cause as Error);

interface Flow {
  run(input: { message: string }, options?: object): Promise<unknown>;
  resume(checkpoint: RunnerPauseOutcome['checkpoint'], input?: unknown): Promise<unknown>;
  attach(recorder: object): unknown;
  on(type: '*', listener: (event: object) => void): unknown;
  getSnapshot(): unknown;
}
const go = { message: 'go' };

afterEach(() => vi.restoreAllMocks());

describe('the flow ends before its next step', () => {
  for (const [name, compose] of Object.entries(FLOWS)) {
    it(`${name}: says which sign-in is missing, hands over the link and pays nothing`, async () => {
      const world = newWorld();
      const error = await failureOf((compose(world, blocked(world)) as Flow).run(go));
      expect(error.message).toContain("Authorization required for 'bank' (tool='look_up'");
      expect(signInOf(error)).toBeInstanceOf(CredentialConsentRequiredError);
      expect(signInOf(error)).toMatchObject({
        code: 'ERR_CREDENTIAL_CONSENT_REQUIRED',
        service: 'bank',
        tool: 'look_up',
        authorizationUrl: link(world.links),
      });
      expect(world.ran).toEqual([]);
    });
  }

  for (const reactMode of ['classic', 'dynamic', 'dynamic-grouped', 'dynamic-whole-pass']) {
    it(`${reactMode}: by itself, in a Sequence and in a Parallel inside a Sequence`, async () => {
      for (const compose of [
        (_: World, member: Runner) => member,
        FLOWS.Sequence,
        FLOWS.Parallel,
      ]) {
        const world = newWorld();
        const flow = compose!(world, blocked(world, { reactMode })) as Flow;
        expect(signInOf(await failureOf(flow.run(go)))).toMatchObject({
          service: 'bank',
          authorizationUrl: link(world.links),
        });
        expect(world.ran).toEqual([]);
      }
    });
  }

  it.each(['enforce', 'observe'])(
    'a member whose answer is validated (%s) ends the flow the same way',
    async (mode) => {
      const world = newWorld();
      const validated = ((builder: { outputSchema(schema: object): never }) =>
        (builder.outputSchema({ parse: (value: unknown) => value }) as Validates).answerValidation({
          id: 'v',
          version: '1',
          mode,
          validate: () => ({ checks: [{ id: 'v', disposition: 'checked-pass' }] }),
        })) as never as Build;
      const flow = then(blocked(world, {}, validated), pays(world)) as Flow;
      expect(await failureOf(flow.run(go))).toBeInstanceOf(CredentialConsentRequiredError);
      expect(world.ran).toEqual([]);
    },
  );

  it('every flow inside every flow stops before it pays', async () => {
    for (const method of ['error', 'info', 'log'] as const)
      vi.spyOn(console, method).mockImplementation(() => undefined);
    for (const inner of Object.values(FLOWS))
      for (const outer of Object.values(FLOWS)) {
        const world = newWorld();
        const flow = outer(world, inner(world, blocked(world)) as Runner) as Flow;
        const error = await failureOf(flow.run(go));
        expect(inspect(error, { depth: 9 })).not.toContain(SECRET);
        expect(world.ran).toEqual([]);
      }
  });
});

interface Validates {
  answerValidation(config: object): never;
}

describe('the flow goes on when it may', () => {
  it('the person signed in, and the tool ran on the second call', async () => {
    const world = newWorld(1);
    const member = agentFor(world, [['look_up'], ['look_up'], 'answer']);
    expect(isPaused(await (then(member, pays(world)) as Flow).run(go))).toBe(false);
    expect(world.ran).toEqual(['look_up', 'pay']);
  });

  it('a Parallel that forgives a failed branch hands its merge the reason', async () => {
    const world = newWorld();
    const forgiving = Parallel.create()
      .branch('x', blocked(world))
      .branch('y', talks(world))
      .mergeOutcomesWithFn(json)
      .build();
    const outcomes = JSON.parse(String(await forgiving.run(go)));
    expect(outcomes).toMatchObject({ x: { ok: false }, y: { ok: true } });
    expect(outcomes.x.error).toContain("Authorization required for 'bank'");
    expect(outcomes.x.error).not.toContain(SECRET);
  });

  it('a Parallel in which another branch failed first still has the sign-in error on its cause', async () => {
    for (const inner of [false, true]) {
      const world = newWorld();
      const down = { name: 'mock', complete: () => Promise.reject(new Error('the model is down')) };
      const member = blocked(world);
      const flow = Parallel.create()
        .branch('first', Agent.create({ provider: down, model: 'mock' }).system('bot').build())
        .branch('second', inner ? parallelOf(world, member) : member)
        .mergeWithFn(json)
        .build();
      const error = await failureOf(flow.run(go));
      expect(String(error)).toContain('the model is down');
      expect(signInOf(error).authorizationUrl).toBe(link(world.links));
    }
  });

  it('a pass of a Loop is not blamed for the pass before it', async () => {
    const world = newWorld();
    const forgiving = Parallel.create()
      .branch('x', agentFor(world, [['look_up'], 'answer', 'answer']))
      .branch('y', talks(world))
      .mergeOutcomesWithFn(json)
      .build();
    const answer = await Loop.create().repeat(forgiving).times(2).build().run(go);
    expect(JSON.parse(String(answer))).toMatchObject({ x: { ok: true }, y: { ok: true } });
  });
});

describe('a question in between', () => {
  for (const [place, compose] of [
    ['by itself', (_: World, member: Runner) => member],
    ['in a flow', FLOWS.Sequence!],
  ] as const) {
    it(`${place}: the sign-in is still missing after the answer, and the link is gone`, async () => {
      const world = newWorld();
      const script: Step[] = [['look_up'], ['ask'], 'answer'];
      const flow = compose(world, agentFor(world, script)) as Flow;
      const paused = (await flow.run(go)) as RunnerPauseOutcome;
      expect(isPaused(paused)).toBe(true);
      expect(inspect(paused, { depth: 40 })).not.toContain(SECRET);
      const error = await failureOf(flow.resume(structuredClone(paused.checkpoint), 'this one'));
      expect(error).toBeInstanceOf(CredentialConsentRequiredError);
      expect(error).toMatchObject({ service: 'bank', tool: 'look_up', authorizationUrl: '' });
      expect(error.message).toContain('The consent URL is not known here');
      expect(world.ran).toEqual([]);
    });

    it(`${place}: a call that was approved first ends it too, in the default mode`, async () => {
      const world = newWorld();
      const options = { onAuthorizationRequired: 'pause' };
      const flow = compose(world, agentFor(world, [['approved'], 'answer'], options)) as Flow;
      const paused = (await flow.run(go)) as RunnerPauseOutcome;
      expect(isPaused(paused)).toBe(true);
      const approval = checkInApproved({ request: { id: paused.checkIn!.id }, by: 'boss' });
      const error = await failureOf(flow.resume(structuredClone(paused.checkpoint), approval));
      expect(error).toMatchObject({ service: 'bank', authorizationUrl: link(world.links) });
      expect(world.ran).toEqual([]);
    });

    it(`${place}: a "no" to that sign-in, asked again, is an answer: the run goes on`, async () => {
      const world = newWorld();
      const signIn = await approveFirst(world, compose, ['look_up']);
      expect(signIn.paused.pauseData).toMatchObject({ authorization: { service: 'bank' } });
      const answer = await signIn.flow.resume(signIn.paused.checkpoint, { approved: false });
      expect(answer).toMatch(/^all done/);
      expect(world.ran).toEqual(place === 'in a flow' ? ['pay'] : []);
    });

    it(`${place}: a "no" to another check-in is no answer to it: the approved call never ran`, async () => {
      const world = newWorld();
      const { flow, paused } = await approveFirst(world, compose, ['approved']);
      const refusal = checkInDeclined({ request: { id: paused.checkIn!.id }, by: 'boss' });
      const error = await failureOf(flow.resume(paused.checkpoint, refusal));
      expect(error).toMatchObject({ service: 'bank', tool: 'approved' });
      expect(world.ran).toEqual([]);
    });
  }
});

describe('a question beside it', () => {
  const besideIt: Readonly<Record<string, (a: Runner, b: Runner) => unknown>> = {
    Parallel: (a, b) => Parallel.create().branch('a', a).branch('b', b).mergeWithFn(json).build(),
    graph: (a, b) =>
      graph({
        nodes: [
          { id: 'a', runner: a },
          { id: 'b', runner: b },
        ],
        edges: [],
      }),
  };
  for (const [name, both] of Object.entries(besideIt))
    it.each([false, true])(
      `${name}: still names the sign-in after the answer (inside a Sequence: %s)`,
      async (inside) => {
        const world = newWorld();
        const asks = agentFor(world, [['ask'], 'answer']);
        const inner = both(blocked(world), asks);
        const flow = (inside ? then(inner, pays(world)) : inner) as Flow;
        const paused = (await flow.run(go)) as RunnerPauseOutcome;
        expect(isPaused(paused)).toBe(true);
        for (const kept of [SECRET, SESSION]) expect(safeJson(paused)).not.toContain(kept);
        const error = await failureOf(flow.resume(structuredClone(paused.checkpoint), 'this one'));
        expect(error.message).toContain("Authorization required for 'bank' (tool='look_up'");
        expect(signInOf(error)).toMatchObject({ service: 'bank', authorizationUrl: '' });
        expect(world.ran).toEqual([]);
      },
    );

  it('a Parallel that forgives the branch hands its merge the reason after the answer too', async () => {
    const world = newWorld();
    const flow = Parallel.create()
      .branch('a', blocked(world))
      .branch('b', agentFor(world, [['ask'], 'answer']))
      .mergeOutcomesWithFn(json)
      .build();
    const { checkpoint } = (await flow.run(go)) as RunnerPauseOutcome;
    const outcomes = JSON.parse(String(await flow.resume(checkpoint, 'this one')));
    expect(outcomes).toMatchObject({ a: { ok: false }, b: { ok: true } });
    expect(outcomes.a.error).toContain("Authorization required for 'bank'");
  });
});

interface Asked {
  readonly flow: Flow;
  readonly paused: RunnerPauseOutcome;
}

/** In the default mode: a call is approved and its sign-in is missing, so the model calls `next`, which asks again. */
async function approveFirst(
  world: World,
  compose: (world: World, member: Runner) => unknown,
  next: Step,
): Promise<Asked> {
  const script: Step[] = [['approved'], next, 'answer'];
  const flow = compose(
    world,
    agentFor(world, script, { onAuthorizationRequired: 'pause' }),
  ) as Flow;
  const first = (await flow.run(go)) as RunnerPauseOutcome;
  const approval = checkInApproved({ request: { id: first.checkIn!.id }, by: 'boss' });
  const paused = (await flow.resume(first.checkpoint, approval)) as RunnerPauseOutcome;
  expect(isPaused(paused)).toBe(true);
  return { flow, paused };
}

describe('whose sign-in it is', () => {
  it('two runs of one flow at once each get their own link', async () => {
    const world = newWorld();
    const flow = () => (then(blocked(world), pays(world)) as Flow).run(go);
    const errors = (await Promise.all([flow(), flow()].map(failureOf))) as never as {
      sessionId: string;
      authorizationUrl: string;
    }[];
    expect(new Set(errors.map(({ sessionId }) => sessionId)).size).toBe(2);
    for (const { sessionId, authorizationUrl } of errors)
      expect(authorizationUrl).toBe(link(Number(sessionId.slice(SESSION.length))));
  });

  it('two members that miss one service at once are told apart', async () => {
    const world = newWorld();
    const flow = parallelOf(world, blocked(world));
    const both = Parallel.create()
      .branch('a', blocked(world))
      .branch('b', blocked(world))
      .mergeWithFn(json)
      .build();
    for (const run of [flow, both]) {
      const { sessionId, authorizationUrl } = signInOf(await failureOf(run.run(go)));
      expect(authorizationUrl).toBe(link(Number(sessionId.slice(SESSION.length))));
    }
  });
});

describe('a chart that an app runs by hand', () => {
  const identity = { conversationId: 'c1' };

  it('ends with the error, because nobody there reads a verdict', async () => {
    const world = newWorld();
    const chart = blocked(world).getSpec();
    const run = new FlowChartExecutor(chart).run({ input: { ...go, identity } });
    expect(await failureOf(run)).toMatchObject({ authorizationUrl: link(1) });
  });

  it('does not run the next stage of the chart it is mounted in', async () => {
    const world = newWorld();
    const chart = flowChart('Start', () => undefined, 'start')
      .addSubFlowChartNext('member', blocked(world).getSpec(), 'Member', {
        inputMapper: () => ({ ...go, identity }),
        outputMapper: (reply: unknown) => ({ reply }),
      })
      .addFunction('Pay', () => void world.ran.push('pay'), 'pay')
      .build();
    expect(await failureOf(new FlowChartExecutor(chart).run())).toMatchObject({ service: 'bank' });
    expect(world.ran).toEqual([]);
  });
});

describe('the link reaches the caller and nobody else', () => {
  it('no record, event, recorder or console line has it', async () => {
    const lines: unknown[] = [];
    for (const method of ['error', 'warn', 'info', 'log', 'debug'] as const)
      vi.spyOn(console, method).mockImplementation((...line) => void lines.push(...line));
    for (const compose of Object.values(FLOWS)) {
      const world = newWorld();
      const flow = compose(world, blocked(world)) as Flow;
      const seen: unknown[] = [];
      const keep = (event: object) => void seen.push(event);
      flow.on('*', keep);
      flow.attach({
        id: 'spy',
        onError: keep,
        onWrite: keep,
        onCommit: keep,
        onEmit: keep,
        onStageExecuted: keep,
        onSubflowExit: keep,
        onRunFailed: keep,
      });
      const error = await failureOf(flow.run(go));
      expect(signInOf(error).authorizationUrl).toContain(SECRET);
      expect(signInOf(error).sessionId).toContain(SESSION);
      // The provider's id of the sign-in is in one event, for whoever follows the sign-in, and nowhere else.
      for (const one of [error, flow.getSnapshot(), lines])
        expect(inspect(one, { depth: 40, maxArrayLength: null })).not.toContain(SESSION);
      const everything = [error, seen, flow.getSnapshot(), lines];
      expect(seen.length).toBeGreaterThan(0);
      for (const one of everything) {
        expect(inspect(one, { depth: 40, maxArrayLength: null })).not.toContain(SECRET);
        expect(safeJson(one)).not.toContain(SECRET);
      }
    }
  });

  it('the turn is remembered as it is for an agent by itself', async () => {
    const kept: number[] = [];
    for (const compose of [(_: World, member: Runner) => member, FLOWS.Sequence!]) {
      const world = newWorld();
      const store = new InMemoryStore();
      const memory = defineMemory({
        id: 'turns',
        type: 'episodic',
        strategy: { kind: 'window', size: 5 },
        store,
      });
      const remembers = ((builder: { memory(m: object): never }) =>
        builder.memory(memory)) as never as Build;
      const identity = { conversationId: 'c1' };
      await failureOf(
        (compose(world, blocked(world, {}, remembers)) as Flow).run({ ...go, identity } as never),
      );
      const { entries } = await store.list(identity);
      expect(json(entries)).not.toContain(SECRET);
      kept.push(entries.length);
    }
    expect(kept[0]).toBeGreaterThan(0);
    expect(kept[1]).toBe(kept[0]);
  });
});

/** JSON of a value that can hold cycles and errors. */
function safeJson(value: unknown): string {
  const above = new WeakSet<object>();
  return JSON.stringify(value, (_key, one: unknown) => {
    if (typeof one === 'bigint') return String(one);
    if (typeof one !== 'object' || one === null) return one;
    if (above.has(one)) return '[seen]';
    above.add(one);
    return one;
  });
}
