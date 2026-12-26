/**
 * Security — a sign-in that is asked again: who sees the new link, and what everybody else sees.
 *
 * To the engine a resume that came too early is a run that failed. Nobody outside may notice: a live viewer sees the
 * question again and no failure. The link is a bearer capability (whoever holds it can finish the sign-in), so it
 * goes to the caller and nowhere else: no event, recorder, snapshot, narrative, recording or console line. A
 * provider that fails can put the link, or a secret of its own, on its error. That error goes nowhere at all.
 */
import { inspect } from 'node:util';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { leavesSignInOpen } from '../../../src/core/signInStillOpen.js';
import {
  Agent,
  defineTool,
  inMemoryDecisionLedger,
  isPaused,
  Loop,
  Parallel,
  Sequence,
  type RunnerPauseOutcome,
} from '../../../src/index.js';
import type { LLMProvider } from '../../../src/provider-contract/types.js';
import { recordRun } from '../../../src/recorders/observability/recordRun.js';

/** The part of the link that makes it a capability. */
const SECRET = 'SECRET_STATE';

/** Calls `tool` once, then says what it did. */
const calls = (world: World, tool: string): LLMProvider => ({
  name: 'mock',
  complete: async ({ messages }) => {
    world.models += 1;
    const over = messages.some(({ role }) => role === 'tool');
    return {
      content: over ? `${tool} is over` : '',
      toolCalls: over ? [] : [{ id: `${tool}-1`, name: tool, args: { card: 'CARD_4242' } }],
      usage: { input: 1, output: 1 },
      stopReason: over ? 'stop' : 'tool_use',
    };
  },
});

const newWorld = () => ({
  signedIn: false,
  down: false,
  links: 0,
  models: 0,
  ran: [] as string[],
  /** Runs while a resume waits for the credential provider. */
  asked: undefined as (() => Promise<void>) | undefined,
});
type World = ReturnType<typeof newWorld>;

const agentFor = (world: World, tool: string, { needs = true, options = {} } = {}) =>
  Agent.create({
    provider: calls(world, tool),
    model: 'mock',
    credentials: {
      name: 'vault',
      getCredential: async () => {
        await world.asked?.();
        if (world.down)
          throw Object.assign(new Error('the vault is down'), {
            authorizationUrl: `https://bank.example/authorize?state=${SECRET}`,
            config: { data: `client_secret=${SECRET}` },
            cause: new Error(SECRET),
          });
        return world.signedIn
          ? { status: 'issued', credential: { kind: 'bearer', token: 'T' } }
          : {
              status: 'authorization-required',
              authorizationUrl: `https://bank.example/authorize?state=${SECRET}_${(world.links += 1)}`,
              sessionId: 's1',
            };
      },
    },
    ...options,
  } as never)
    .system('bot')
    .tool(
      defineTool({
        name: tool,
        description: tool,
        inputSchema: { type: 'object', properties: { card: { type: 'string' } } },
        execute: async () => {
          world.ran.push(tool);
          return 'ok';
        },
        ...(needs && { needs: { credential: 'bank' } }),
      } as never),
    )
    .build();

interface Watched {
  run(input: { message: string }): Promise<unknown>;
  resume(checkpoint: Checkpoint, input?: unknown, options?: object): Promise<unknown>;
  attach(recorder: object): unknown;
  on(type: '*', listener: (event: { type: string; payload: object; meta: Meta }) => void): unknown;
  getSnapshot(): unknown;
  /** An agent has one, a flow has none. */
  getLastNarrativeEntries?(): unknown;
}
type Checkpoint = RunnerPauseOutcome['checkpoint'];
type Meta = { runId: string };

const pays = (world: World) => agentFor(world, 'pay', { needs: false });
const RUNNERS: readonly (readonly [string, (world: World) => unknown])[] = [
  ['an agent', (world) => agentFor(world, 'look_up')],
  [
    'an agent with deferred observers',
    (world) => agentFor(world, 'look_up', { options: { observerDelivery: 'deferred' } }),
  ],
  [
    'an agent that keeps card numbers out of its records',
    (world) => agentFor(world, 'look_up', { options: { redact: { keys: ['card'] } } }),
  ],
  [
    'an agent whose records keep no error text',
    (world) =>
      agentFor(world, 'look_up', {
        options: { redact: { keys: ['card', 'message', 'error', 'code', 'name'] } },
      }),
  ],
  [
    'a flow',
    (world) =>
      Sequence.create().step('first', agentFor(world, 'look_up')).step('next', pays(world)).build(),
  ],
  [
    'a flow in a flow',
    (world) =>
      Sequence.create()
        .step(
          'inner',
          Loop.create()
            .repeat(Sequence.create().step('first', agentFor(world, 'look_up')).build())
            .times(1)
            .build(),
        )
        .step('next', pays(world))
        .build(),
  ],
];

/** What a store gives back: plain JSON, and a new object for every attempt. */
const stored = (checkpoint: Checkpoint): Checkpoint =>
  JSON.parse(JSON.stringify(checkpoint)) as Checkpoint;
const everything = (value: unknown): string =>
  inspect(value, { depth: null, showHidden: true, maxArrayLength: null, maxStringLength: null });
const linkOf = ({ pauseData }: { pauseData?: unknown }) =>
  (pauseData as { authorization: { authorizationUrl: string } }).authorization.authorizationUrl;

async function pausedRun(build: (world: World) => unknown) {
  const world = newWorld();
  const runner = build(world) as Watched;
  const printed: unknown[] = [];
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const)
    vi.spyOn(console, method).mockImplementation((...line) => void printed.push(line));
  const events: { type: string; payload: object; meta: Meta }[] = [];
  runner.on('*', (event) => void events.push(event));
  const recording = recordRun(runner as never);
  const asked = await runner.run({ message: 'go' });
  if (!isPaused(asked)) throw new Error('the run did not ask');
  const first = events.splice(0);
  const raw: unknown[] = [];
  runner.attach(rawRecorder(raw));
  /** Everything that somebody else than the caller can see. */
  const surfaces = () => ({
    events: [first, events],
    recorder: raw,
    snapshot: runner.getSnapshot(),
    narrative: runner.getLastNarrativeEntries?.(),
    recording: recording.toRecording(),
    console: printed,
  });
  return { world, runner, events, first, raw, surfaces, asked: asked as RunnerPauseOutcome };
}

/** Keeps every event of the engine as it comes. */
const rawRecorder = (into: unknown[]) => ({
  id: 'raw',
  ...Object.fromEntries(
    [
      ...['onRunStart', 'onRunEnd', 'onRunFailed', 'onStageStart', 'onStageEnd', 'onStageExecuted'],
      ...['onRead', 'onWrite', 'onCommit', 'onEmit', 'onError', 'onPause', 'onResume'],
      ...['onNext', 'onDecision', 'onFork', 'onSelected', 'onSubflowEntry', 'onSubflowExit'],
    ].map((hook) => [hook, (event: unknown) => void into.push([hook, event])]),
  ),
});

function expectNoSecretIn(surfaces: object): void {
  for (const [name, surface] of Object.entries(surfaces))
    expect(everything(surface), `${name} has the secret`).not.toContain(SECRET);
}

afterEach(() => void vi.restoreAllMocks());

describe.each(RUNNERS)('a sign-in that is not done yet, asked by %s', (_name, build) => {
  it('goes back to the caller with the new link, and the link is nowhere else', async () => {
    const { runner, raw, surfaces, asked } = await pausedRun(build);
    const again = (await runner.resume(stored(asked.checkpoint))) as RunnerPauseOutcome;
    expect(isPaused(again)).toBe(true);
    expect(linkOf(asked)).toContain(`${SECRET}_1`);
    for (const from of [again, again.checkpoint]) expect(linkOf(from)).toContain(`${SECRET}_2`);
    // One link, and it is the one that works now.
    expect(JSON.stringify(again.checkpoint).split(SECRET)).toHaveLength(2);
    expect(raw.length).toBeGreaterThan(0);
    expectNoSecretIn(surfaces());
  });

  it('is a pause to a live viewer, and no failure', async () => {
    const { runner, events, first, asked } = await pausedRun(build);
    await runner.resume(stored(asked.checkpoint));
    const requests = (from: typeof events) =>
      from.filter(({ type }) => type === 'agentfootprint.pause.request');
    expect(requests(events)).toHaveLength(1);
    expect(requests(events)[0]!.payload).toEqual(requests(first)[0]!.payload);
    const seen = events.map(({ type }) => type);
    expect(seen).not.toContain('agentfootprint.error.fatal');
    expect(seen).not.toContain('agentfootprint.stream.tool_end');
    // The note about this leg went with it.
    expect(leavesSignInOpen(events[events.length - 1]!.meta.runId)).toBe(false);
  });

  it('that cannot be checked is a failure to a live viewer, and no question', async () => {
    const { world, runner, events, surfaces, asked } = await pausedRun(build);
    world.down = true;
    const refused = await runner.resume(stored(asked.checkpoint)).catch((error: unknown) => error);
    expect(refused).toMatchObject({ code: 'ERR_SIGN_IN_NOT_CHECKED' });
    expectNoSecretIn({ ...surfaces(), refused });
    const seen = events.map(({ type }) => type);
    expect(seen.filter((type) => type === 'agentfootprint.error.fatal')).toHaveLength(1);
    expect(seen).not.toContain('agentfootprint.pause.request');
    expect([world.models, world.ran]).toEqual([1, []]);
  });

  it('runs once when it is done: the resume after that is a clean run', async () => {
    const { world, runner, events, asked } = await pausedRun(build);
    const again = (await runner.resume(stored(asked.checkpoint))) as RunnerPauseOutcome;
    world.signedIn = true;
    events.length = 0;
    expect(isPaused(await runner.resume(stored(again.checkpoint)))).toBe(false);
    expect(world.ran.filter((tool) => tool === 'look_up')).toHaveLength(1);
    const seen = events.map(({ type }) => type);
    expect(seen).not.toContain('agentfootprint.error.fatal');
    expect(seen).not.toContain('agentfootprint.pause.request');
  });
});

it.each(RUNNERS)(
  'a caller who leaves gets the question or an error, and a live viewer the same, asked by %s',
  async (_name, build) => {
    const { runner, events, asked } = await pausedRun(build);
    const ended = { asked: 0, failed: 0 };
    // The caller leaves one step later each time: before the provider was asked, after it answered, and so on.
    for (let steps = 0; steps < 40; steps += 1) {
      events.length = 0;
      const caller = new AbortController();
      const resumed = runner
        .resume(stored(asked.checkpoint), undefined, { signal: caller.signal })
        .then(isPaused, () => false);
      for (let step = 0; step < steps; step += 1) await Promise.resolve();
      caller.abort(new Error('the caller left'));
      const again = await resumed;
      ended[again ? 'asked' : 'failed'] += 1;
      const terminal = events
        .map(({ type }) => type)
        .filter((type) => /(pause\.request|error\.fatal)$/.test(type));
      expect(terminal, `after ${steps} steps`).toEqual([
        again ? 'agentfootprint.pause.request' : 'agentfootprint.error.fatal',
      ]);
    }
    expect(ended.asked).toBeGreaterThan(0);
    expect(ended.failed).toBeGreaterThan(0);
  },
);

it.each([
  ['the person signed in', undefined],
  ['the person said no', { approved: false }],
])('is not asked again when another resume used it meanwhile: %s', async (_what, answer) => {
  for (const down of [false, true]) {
    const world = newWorld();
    // One agent has one run at a time, so the other resume is another agent's, with the same ledger.
    const options = { decisionLedger: inMemoryDecisionLedger() };
    const [agent, other] = [1, 2].map(
      () => agentFor(world, 'look_up', { options }) as unknown as Watched,
    ) as [Watched, Watched];
    const asked = (await agent.run({ message: 'go' })) as RunnerPauseOutcome;
    world.asked = async () => {
      world.asked = undefined;
      world.signedIn = answer === undefined;
      await other.resume(stored(asked.checkpoint), answer);
      world.signedIn = false;
      world.down = down;
    };
    await expect(agent.resume(stored(asked.checkpoint))).rejects.toMatchObject({
      reason: 'already-answered',
      gate: 'credential',
    });
    expect(world.ran).toEqual(answer === undefined ? ['look_up'] : []);
  }
});

it('a used question comes back once more with a ledger of your own, and is refused after the sign-in', async () => {
  const world = newWorld();
  const spent = new Set<string>();
  const decisionLedger = {
    spend: (id: string) => !spent.has(id) && spent.add(id).has(id),
    isSpent: (id: string) => spent.has(id),
  };
  const flow = Sequence.create()
    .step('first', agentFor(world, 'look_up', { options: { decisionLedger } }))
    .step('next', pays(world))
    .build() as unknown as Watched;
  const asked = (await flow.run({ message: 'go' })) as RunnerPauseOutcome;
  await flow.resume(stored(asked.checkpoint), { approved: false });
  expect(world.ran).toEqual(['pay']);

  expect(isPaused(await flow.resume(stored(asked.checkpoint)))).toBe(true);
  world.signedIn = true;
  await expect(flow.resume(stored(asked.checkpoint))).rejects.toMatchObject({
    reason: 'already-answered',
  });
  expect(world.ran).toEqual(['pay']);
});

it('an agent that asked again says that a person must answer', async () => {
  const world = newWorld();
  const agent = agentFor(world, 'look_up');
  const asked = (await agent.run({ message: 'go' })) as RunnerPauseOutcome;
  await agent.resume(stored(asked.checkpoint), undefined as never);
  expect(await agent.assessment()).toMatchObject({ standing: 'ask' });
});

it('an agent of a new server that asked again takes no other message before the answer', async () => {
  const world = newWorld();
  const asked = (await agentFor(world, 'look_up').run({ message: 'go' })) as RunnerPauseOutcome;
  const restarted = agentFor(world, 'look_up');
  const again = await restarted.resume(stored(asked.checkpoint), undefined as never);
  expect(isPaused(again)).toBe(true);
  await expect(restarted.followUp('hello')).rejects.toMatchObject({ code: 'ERR_PENDING_QUESTION' });
  expect(world.ran).toEqual([]);
});

it('an agent that asked again still knows its conversation', async () => {
  const world = newWorld();
  const agent = agentFor(world, 'look_up');
  const asked = (await agent.run({ message: 'go' })) as RunnerPauseOutcome;
  const before = agent.checkpoint();
  await agent.resume(stored(asked.checkpoint), undefined as never);
  expect(agent.checkpoint()?.history).toEqual(before?.history);
});

it.each([
  ['every branch must succeed', false],
  ['failed branches are accepted', true],
])('two branches that both wait are asked in turn, when %s', async (_what, tolerant) => {
  const world = newWorld();
  const branches = Parallel.create()
    .branch('one', agentFor(world, 'one'))
    .branch('two', agentFor(world, 'two'));
  const merge = (results: object) => Object.keys(results).join(' and ');
  const both = tolerant ? branches.mergeOutcomesWithFn(merge) : branches.mergeWithFn(merge);
  const flow = Sequence.create().step('both', both.build()).step('next', pays(world)).build();
  const resume = (from: RunnerPauseOutcome) =>
    flow.resume(stored(from.checkpoint), undefined) as Promise<RunnerPauseOutcome>;
  const toolOf = ({ pauseData }: RunnerPauseOutcome) =>
    (pauseData as { toolName: string }).toolName;

  const first = (await flow.run({ message: 'go' })) as RunnerPauseOutcome;
  const again = await resume(await resume(first));
  expect(toolOf(again)).toBe('one');
  expect(world.ran).toEqual([]);

  world.signedIn = true;
  const second = await resume(again);
  expect(toolOf(second)).toBe('two');
  world.signedIn = false;
  const secondAgain = await resume(second);
  expect(toolOf(secondAgain)).toBe('two');
  expect(world.ran).toEqual(['one']);

  world.signedIn = true;
  expect(isPaused(await resume(secondAgain))).toBe(false);
  expect(world.ran).toEqual(['one', 'two', 'pay']);
  for (const used of [first, again, second, secondAgain])
    await expect(resume(used)).rejects.toMatchObject({ reason: 'already-answered' });
  expect(world.ran).toEqual(['one', 'two', 'pay']);
});
