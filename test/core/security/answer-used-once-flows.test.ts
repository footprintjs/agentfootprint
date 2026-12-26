/**
 * Security — a saved sign-in pause inside a flow of several agents carries that flow on once.
 *
 * Resumed before the person has signed in, the flow waits: no tool runs, no model is called, and no next step runs,
 * which can be a payment. The same question comes back with the provider's new link, and the pause stays open.
 *
 * Two things end the question without its call: the person says no, or a permission refuses the call. The flow goes
 * on then, and that uses the pause up: the same saved copy, resumed again, would run the later steps a second time.
 */
import { flowChart, FlowChartExecutor } from 'footprintjs';
import { describe, expect, it, vi } from 'vitest';
import {
  Agent,
  Conditional,
  defineTool,
  graph,
  inMemoryDecisionLedger,
  isPaused,
  Loop,
  Parallel,
  Sequence,
  workflow,
  type DecisionLedger,
  type RunnerPauseOutcome,
} from '../../../src/index.js';
import type { LLMProvider } from '../../../src/provider-contract/types.js';

type Checkpoint = RunnerPauseOutcome['checkpoint'];
type Member = ReturnType<ReturnType<typeof Agent.create>['build']>;
interface Flow {
  run(input: { message: string }): Promise<unknown>;
  resume(checkpoint: Checkpoint, input?: unknown, options?: object): Promise<unknown>;
}

/** Calls each of `tools` once, one after the other, then stops. `asked` hears about every model call. */
const calling = (asked: () => void, ...tools: readonly string[]): LLMProvider => ({
  name: 'mock',
  complete: async ({ messages }) => {
    asked();
    const next = tools[messages.filter((message) => message.role === 'tool').length];
    return {
      content: next === undefined ? `${tools[0]} is over` : '',
      toolCalls: next === undefined ? [] : [{ id: `${next}-1`, name: next, args: {} }],
      usage: { input: 1, output: 1 },
      stopReason: next === undefined ? 'stop' : 'tool_use',
    };
  },
});

/** Why a resumed call may not run, although nobody did anything wrong. Each is over later. */
type Trouble = 'the sign-in is not done' | 'the vault is down' | 'the permission is withdrawn';

/** Two agents: the first looks something up behind a sign-in, and the second pays. */
function world(ledger?: DecisionLedger) {
  const state: { trouble: Trouble | undefined } = { trouble: 'the sign-in is not done' };
  /** Every request for a sign-in makes a new link, as a real provider does. */
  let links = 0;
  const model = vi.fn();
  const lookup = vi.fn(() => 'found');
  const log = vi.fn(() => 'logged');
  const pay = vi.fn(() => 'paid');
  const tool = (name: string, execute: () => string, more: object = {}) =>
    defineTool({
      name,
      description: name,
      inputSchema: { type: 'object', properties: {} },
      execute,
      ...more,
    } as never);
  const credentials = {
    name: 'vault',
    getCredential: async () => {
      if (state.trouble === 'the vault is down') throw new Error('the vault is down');
      return state.trouble === 'the sign-in is not done'
        ? {
            status: 'authorization-required' as const,
            authorizationUrl: `https://bank.example/authorize?state=${(links += 1)}`,
            sessionId: `s${links}`,
          }
        : { status: 'issued' as const, credential: { kind: 'bearer', token: 'T' } };
    },
  };
  const permissionChecker = {
    name: 'rules',
    check: async () => ({
      result:
        state.trouble === 'the permission is withdrawn' ? ('deny' as const) : ('allow' as const),
    }),
  };
  const own = { credentials, ...(ledger !== undefined && { decisionLedger: ledger }) };
  const behindSignIn = { needs: { credential: 'bank' } };
  return {
    state,
    /** How often a model was called. */
    models: () => model.mock.calls.length,
    /** How often each tool ran. */
    ran: () => ({
      lookup: lookup.mock.calls.length,
      log: log.mock.calls.length,
      pay: pay.mock.calls.length,
    }),
    /** @param then What this agent calls after the lookup, whatever became of it. */
    signsIn: (...then: readonly 'log'[]) =>
      Agent.create({
        provider: calling(model, 'lookup', ...then),
        model: 'mock',
        permissionChecker,
        ...own,
      } as never)
        .system('a')
        .tool(tool('lookup', lookup, behindSignIn))
        .tool(tool('log', log))
        .build(),
    pays: (more: { behindSignIn?: true } = {}) =>
      Agent.create({ provider: calling(model, 'pay'), model: 'mock', ...own } as never)
        .system('b')
        .tool(tool('pay', pay, more.behindSignIn === true ? behindSignIn : {}))
        .build(),
  };
}

const quiet = () =>
  Agent.create({
    provider: {
      name: 'mock',
      complete: async () => ({
        content: 'nothing to add',
        toolCalls: [],
        usage: { input: 1, output: 1 },
        stopReason: 'stop',
      }),
    },
    model: 'mock',
  })
    .system('c')
    .build();

/** A chart the app built itself, with no composition of this library around the two agents. */
function ownChart(first: Member, next: Member): Flow {
  const mount = {
    inputMapper: () => ({ message: 'go', identity: { conversationId: 'one' } }),
    outputMapper: (output: unknown) => ({ said: output }),
  };
  const chart = flowChart('Start', () => undefined, 'start')
    .addSubFlowChartNext('first', first.getSpec(), 'First', mount as never)
    .addSubFlowChartNext('next', next.getSpec(), 'Next', mount as never)
    .build();
  const outcome = (executor: FlowChartExecutor, result: unknown) =>
    executor.isPaused() ? { paused: true, checkpoint: executor.getCheckpoint() } : result;
  return {
    run: async () => {
      const executor = new FlowChartExecutor(chart);
      return outcome(executor, await executor.run());
    },
    resume: async (checkpoint, input) => {
      const executor = new FlowChartExecutor(chart);
      return outcome(executor, await executor.resume(checkpoint as never, input));
    },
  };
}

const either = (first: Member) =>
  Conditional.create()
    .when('first', () => true, first)
    .otherwise('quiet', quiet())
    .build();
const together = (first: Member) =>
  Parallel.create()
    .branch('first', first)
    .branch('quiet', quiet())
    .mergeOutcomesWithFn((outcomes) => Object.keys(outcomes).join(' and '))
    .build();

const FLOWS: readonly (readonly [string, (first: Member, next: Member) => Flow])[] = [
  [
    'a Sequence',
    (first, next) => Sequence.create().step('first', first).step('next', next).build(),
  ],
  ['a workflow', (first, next) => workflow(first, next) as never],
  [
    'a graph',
    (first, next) =>
      graph({
        nodes: [
          { id: 'first', runner: first },
          { id: 'next', runner: next },
        ],
        edges: [{ from: 'first', to: 'next' }],
      }) as never,
  ],
  [
    'a Conditional, then a step',
    (first, next) => Sequence.create().step('either', either(first)).step('next', next).build(),
  ],
  [
    'a Parallel that accepts failed branches, then a step',
    (first, next) => Sequence.create().step('both', together(first)).step('next', next).build(),
  ],
  [
    'a Loop of the two',
    (first, next) =>
      Loop.create()
        .repeat(Sequence.create().step('first', first).step('next', next).build())
        .times(1)
        .build(),
  ],
  ['a chart the app built', ownChart],
];

/** What a store gives back: plain JSON, and a new object for every attempt. */
const stored = (checkpoint: Checkpoint): Checkpoint =>
  JSON.parse(JSON.stringify(checkpoint)) as Checkpoint;

async function askedBy(flow: Flow): Promise<Checkpoint> {
  const out = await flow.run({ message: 'go' });
  if (!isPaused(out)) throw new Error('the flow did not ask');
  return out.checkpoint;
}

const usedUp = { code: 'ERR_RESUME_DECISION', reason: 'already-answered', gate: 'credential' };

/** A graph names its node around the error that ended it, and keeps that error as the cause. */
const original = (error: unknown): unknown =>
  error instanceof Error && !('code' in error) && error.cause instanceof Error
    ? error.cause
    : error;
/** What `resumed` was refused with. */
const refusalOf = (resumed: Promise<unknown>): Promise<unknown> =>
  resumed.then(() => 'not refused', original);

/** An app that resumes a chart with its own executor has no runner of this library to ask again: it hears why. */
const asksAgain = (name: string): boolean => name !== 'a chart the app built';
const tooEarly = { code: 'ERR_SIGN_IN_STILL_OPEN', name: 'SignInStillOpenError' };

describe.each(FLOWS)('a saved sign-in pause in %s', (name, build) => {
  /** Resume `checkpoint` before the person has signed in. The checkpoint to resume next. */
  const resumeTooEarly = async (flow: Flow, checkpoint: Checkpoint): Promise<Checkpoint> => {
    const resumed = flow.resume(stored(checkpoint), undefined);
    if (!asksAgain(name)) {
      expect(await refusalOf(resumed)).toMatchObject(tooEarly);
      return checkpoint;
    }
    const again = await resumed;
    if (!isPaused(again)) throw new Error('the sign-in is not done: the flow must ask again');
    const link = (from: Checkpoint) =>
      (from.pauseData as { authorization: { authorizationUrl: string } }).authorization
        .authorizationUrl;
    expect(link(again.checkpoint)).toMatch(/^https:\/\/bank\.example\/authorize\?state=\d+$/);
    expect(link(again.checkpoint)).not.toBe(link(checkpoint));
    return again.checkpoint;
  };

  it('waits, resumed too early any number of times: then the look-up and the payment run once each', async () => {
    const { state, ran, models, signsIn, pays } = world();
    const flow = build(signsIn(), pays());
    const first = await askedBy(flow);
    const before = models();
    const second = await resumeTooEarly(flow, first);
    const third = await resumeTooEarly(flow, second);
    await resumeTooEarly(flow, first);
    expect(ran()).toEqual({ lookup: 0, log: 0, pay: 0 });
    expect(models()).toBe(before);

    state.trouble = undefined;
    expect(isPaused(await flow.resume(stored(third), undefined))).toBe(false);
    expect(ran()).toEqual({ lookup: 1, log: 0, pay: 1 });
    // Every copy, old or new, is of the one question.
    for (const copy of [first, second, third])
      expect(await refusalOf(flow.resume(stored(copy), undefined))).toMatchObject(usedUp);
    expect(ran()).toEqual({ lookup: 1, log: 0, pay: 1 });
  });

  it('goes on from the first copy, too, after the question was asked again', async () => {
    const { state, ran, signsIn, pays } = world();
    const flow = build(signsIn(), pays());
    const first = await askedBy(flow);
    const second = await resumeTooEarly(flow, first);
    state.trouble = undefined;
    await flow.resume(stored(first), undefined);
    expect(await refusalOf(flow.resume(stored(second), undefined))).toMatchObject(usedUp);
    expect(ran()).toEqual({ lookup: 1, log: 0, pay: 1 });
  });

  it('rejects while the vault is down, and stays open', async () => {
    const { state, ran, models, signsIn, pays } = world();
    const flow = build(signsIn(), pays());
    const checkpoint = await askedBy(flow);
    const before = models();
    const resume = () => flow.resume(stored(checkpoint), undefined);
    state.trouble = 'the vault is down';
    const refused = (await refusalOf(resume())) as Error;
    expect(refused).toMatchObject({ code: 'ERR_SIGN_IN_NOT_CHECKED' });
    // The provider's own words are for the app's log, and stay out of the message.
    expect(refused.message).not.toContain('the vault is down');
    expect(refused.cause).toEqual(new Error('the vault is down'));
    expect(ran()).toEqual({ lookup: 0, log: 0, pay: 0 });
    expect(models()).toBe(before);

    state.trouble = undefined;
    await resume();
    expect(await refusalOf(resume())).toMatchObject(usedUp);
    expect(ran()).toEqual({ lookup: 1, log: 0, pay: 1 });
  });

  it.each<[string, Trouble | undefined, unknown]>([
    ['the permission is withdrawn', 'the permission is withdrawn', undefined],
    ['the person says no', 'the sign-in is not done', { approved: false, note: 'not today' }],
    ['the person says no after signing in', undefined, { approved: false }],
  ])('carries the flow on once without its call when %s', async (_why, trouble, answer) => {
    const { state, ran, signsIn, pays } = world();
    const flow = build(signsIn('log'), pays());
    const checkpoint = await askedBy(flow);
    const resume = (input: unknown) => flow.resume(stored(checkpoint), input);

    state.trouble = trouble;
    await resume(answer);
    const log = trouble === 'the permission is withdrawn' ? 0 : 1;
    expect(ran()).toEqual({ lookup: 0, log, pay: 1 });
    expect(await refusalOf(resume(answer))).toMatchObject(usedUp);
    state.trouble = undefined;
    expect(await refusalOf(resume(undefined))).toMatchObject(usedUp);
    expect(ran()).toEqual({ lookup: 0, log, pay: 1 });
  });

  it('asks for a sign-in the next step needs when that step is reached, and each pause is used once', async () => {
    const { state, ran, signsIn, pays } = world();
    const flow = build(signsIn(), pays({ behindSignIn: true }));
    const first = await askedBy(flow);
    const second = await flow.resume(stored(first), { approved: false });
    if (!isPaused(second)) throw new Error('the payment needs its own sign-in: it must ask');
    await resumeTooEarly(flow, second.checkpoint);
    expect(await refusalOf(flow.resume(stored(first), undefined))).toMatchObject(usedUp);
    expect(ran()).toEqual({ lookup: 0, log: 0, pay: 0 });

    state.trouble = undefined;
    const pay = () => flow.resume(stored(second.checkpoint), undefined);
    await pay();
    expect(await refusalOf(pay())).toMatchObject(usedUp);
    expect(await refusalOf(flow.resume(stored(first), undefined))).toMatchObject(usedUp);
    expect(ran()).toEqual({ lookup: 0, log: 0, pay: 1 });
  });

  it('waits when two resumes come too early together, and carries the flow on once when two come in time', async () => {
    const used = new Set<string>();
    const ledger: DecisionLedger = {
      spend: async (id) => !used.has(id) && used.add(id) !== undefined,
    };
    const { state, ran, signsIn, pays } = world(ledger);
    const checkpoint = await askedBy(build(signsIn(), pays()));
    const server = () => build(signsIn(), pays());
    await Promise.all([1, 2].map(() => resumeTooEarly(server(), checkpoint)));
    expect(ran()).toEqual({ lookup: 0, log: 0, pay: 0 });
    expect([...used]).toEqual([]);

    state.trouble = undefined;
    const both = await Promise.all(
      [1, 2].map(() => refusalOf(server().resume(stored(checkpoint), undefined))),
    );
    expect(both).toContain('not refused');
    expect(both).toContainEqual(expect.objectContaining(usedUp));
    expect(ran()).toEqual({ lookup: 1, log: 0, pay: 1 });
  });

  it.each<[string, Trouble | undefined, unknown]>([
    ['the call may run', undefined, undefined],
    ['the person says no', 'the sign-in is not done', { approved: false }],
    ['the permission is withdrawn', 'the permission is withdrawn', undefined],
  ])('goes nowhere while the ledger is down and %s', async (_why, trouble, answer) => {
    const memory = inMemoryDecisionLedger();
    let down = true;
    const ledger: DecisionLedger = {
      spend: async (id) => {
        if (down) throw new Error('the ledger is down');
        return memory.spend(id);
      },
    };
    const { state, ran, signsIn, pays } = world(ledger);
    const flow = build(signsIn(), pays());
    const checkpoint = await askedBy(flow);
    const resume = (input: unknown) => flow.resume(stored(checkpoint), input);
    state.trouble = trouble;
    await expect(resume(answer)).rejects.toThrow('the ledger is down');
    expect(ran()).toEqual({ lookup: 0, log: 0, pay: 0 });

    down = false;
    state.trouble = undefined;
    await resume(undefined);
    expect(await refusalOf(resume(undefined))).toMatchObject(usedUp);
    expect(ran()).toEqual({ lookup: 1, log: 0, pay: 1 });
  });
});
