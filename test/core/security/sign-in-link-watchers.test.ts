/**
 * Security — the link of a sign-in question goes to the caller, and to nobody who watches the run.
 *
 *   a stage asks ──▶ the engine reports the question to every recorder (`onPause`) ──▶ the caller gets it
 *
 * Whoever holds the link can finish the sign-in. A recorder can be a log or a dashboard, so it learns that the run waits
 * for a sign-in, and for which service, and never the link.
 */
import { inspect } from 'node:util';

import { FlowChartExecutor } from 'footprintjs';
import { describe, expect, it } from 'vitest';

import { CONSENT_URL_WITHHELD } from '../../../src/identity/consent.js';
import {
  Agent,
  defineTool,
  isPaused,
  Parallel,
  Sequence,
  type RunnerPauseOutcome,
} from '../../../src/index.js';
import type { LLMProvider } from '../../../src/provider-contract/types.js';

const SECRET = 'SECRET_STATE';

const calls = (tool: string): LLMProvider => ({
  name: 'mock',
  complete: async ({ messages }) => {
    const over = messages.some(({ role }) => role === 'tool');
    return {
      content: over ? `${tool} is over` : '',
      toolCalls: over ? [] : [{ id: 'call-1', name: tool, args: {} }],
      usage: { input: 1, output: 1 },
      stopReason: over ? 'stop' : 'tool_use',
    };
  },
});

const newWorld = () => ({ signedIn: new Set<string>(), ran: [] as string[] });
type World = ReturnType<typeof newWorld>;

/** An agent whose one tool needs a sign-in at the bank. Its link names the agent. */
const agentFor = (world: World, name: string, options: object = {}) =>
  Agent.create({
    provider: calls('look_up'),
    model: 'mock',
    credentials: {
      name: 'vault',
      getCredential: async () =>
        world.signedIn.has(name)
          ? { status: 'issued', credential: { kind: 'bearer', token: 'T' } }
          : {
              status: 'authorization-required',
              authorizationUrl: `https://bank.example/authorize?state=${SECRET}_${name}`,
              sessionId: 's1',
            },
    },
    ...options,
  } as never)
    .tool(
      defineTool({
        name: 'look_up',
        description: 'looks something up',
        inputSchema: { type: 'object', properties: {} },
        needs: { credential: 'bank' },
        execute: async () => {
          world.ran.push(name);
          return 'ok';
        },
      } as never),
    )
    .build();

type Checkpoint = RunnerPauseOutcome['checkpoint'];
interface Runner {
  run(input: { message: string }): Promise<unknown>;
  resume(checkpoint: Checkpoint, input?: unknown): Promise<unknown>;
  attach(recorder: object): unknown;
}

const stored = (checkpoint: Checkpoint) => JSON.parse(JSON.stringify(checkpoint)) as Checkpoint;
const linkOf = ({ pauseData }: { pauseData?: unknown }) =>
  (pauseData as { authorization: { authorizationUrl: string } }).authorization.authorizationUrl;
const linkFor = (name: string) => `https://bank.example/authorize?state=${SECRET}_${name}`;
const everything = (value: unknown) =>
  inspect(value, { depth: null, showHidden: true, maxArrayLength: null, maxStringLength: null });

/** Watches `runner`: every question the engine reports. */
function watch(runner: Runner, delivery?: 'deferred') {
  const reported: unknown[] = [];
  runner.attach({
    id: 'watcher',
    ...(delivery && { delivery }),
    onPause: (event: unknown) => void reported.push(event),
  });
  return reported;
}

async function ask(runner: Runner, resumed?: { from: RunnerPauseOutcome }) {
  const outcome = await (resumed === undefined
    ? runner.run({ message: 'go' })
    : runner.resume(stored(resumed.from.checkpoint)));
  if (!isPaused(outcome)) throw new Error('the run did not ask');
  return outcome as RunnerPauseOutcome;
}

const RUNNERS: readonly (readonly [string, (world: World) => unknown])[] = [
  ['an agent', (world) => agentFor(world, 'one')],
  [
    'an agent that hides something in its records',
    (world) => agentFor(world, 'one', { redact: { keys: ['card'] } }),
  ],
  ['a flow', (world) => Sequence.create().step('first', agentFor(world, 'one')).build()],
];

describe.each(RUNNERS)('the sign-in question of %s', (_name, build) => {
  it.each(['inline', 'deferred'] as const)(
    'reaches a watcher (%s) without its link',
    async (tier) => {
      const world = newWorld();
      const runner = build(world) as Runner;
      const reported = watch(runner, tier === 'deferred' ? tier : undefined);
      const asked = await ask(runner);

      expect(reported.length).toBeGreaterThan(0);
      expect(everything(reported)).not.toContain(SECRET);
      // The watcher still learns what the run waits for.
      for (const { pauseData } of reported as { pauseData: { authorization: object } }[])
        expect(pauseData.authorization).toMatchObject({
          service: 'bank',
          authorizationUrl: expect.stringContaining(CONSENT_URL_WITHHELD) as string,
        });

      // The caller gets the link, and so does the page that reads the saved pause.
      for (const from of [asked, asked.checkpoint]) expect(linkOf(from)).toBe(linkFor('one'));
      expect(everything(asked)).not.toContain(CONSENT_URL_WITHHELD);

      world.signedIn.add('one');
      expect(isPaused(await runner.resume(stored(asked.checkpoint)))).toBe(false);
      expect(world.ran).toEqual(['one']);
    },
  );
});

describe('two members that ask at the same time', () => {
  const both = (world: World) =>
    Parallel.create({ id: 'both' })
      .branch('one', agentFor(world, 'one'))
      .branch('two', agentFor(world, 'two'))
      .mergeWithFn((results) => Object.values(results).join(' and '))
      .build() as unknown as Runner;

  it('each keep their own link, over a saved pause as well, and a watcher sees neither', async () => {
    const world = newWorld();
    const runner = both(world);
    const reported = watch(runner);

    const first = await ask(runner);
    expect(linkOf(first)).toBe(linkFor('one'));
    const [waiting] = first.checkpoint.pendingPauses ?? [];
    expect(linkOf(waiting as { pauseData?: unknown })).toBe(linkFor('two'));

    // The engine reports the second question again in the run that answers the first one.
    world.signedIn.add('one');
    const seen = reported.length;
    const second = await ask(runner, { from: first });
    expect(reported.length).toBeGreaterThan(seen);
    for (const from of [second, second.checkpoint]) expect(linkOf(from)).toBe(linkFor('two'));

    world.signedIn.add('two');
    expect(await runner.resume(stored(second.checkpoint))).toBe(
      'look_up is over and look_up is over',
    );
    expect(world.ran).toEqual(['one', 'two']);
    expect(everything(reported)).not.toContain(SECRET);
  });

  it('leave the saved pause as it was', async () => {
    const world = newWorld();
    const runner = both(world);
    const first = await ask(runner);
    const saved = stored(first.checkpoint);
    const before = structuredClone(saved);
    world.signedIn.add('one');
    await runner.resume(saved);
    expect(saved).toEqual(before);
  });
});

it('an app that runs the chart with an executor of its own still gets the link', async () => {
  const executor = new FlowChartExecutor(agentFor(newWorld(), 'one').getSpec());
  await executor.run({ input: { message: 'go', identity: { conversationId: 'c1' } } });
  expect(linkOf(executor.getCheckpoint() as Checkpoint)).toBe(linkFor('one'));
});

it.each([
  ['no question', undefined],
  ['a question of another kind', { authorization: 'yes', question: 'which one?' }],
])('a saved pause with %s is resumed, or refused, as it always was', async (_what, change) => {
  const runner = agentFor(newWorld(), 'one') as unknown as Runner;
  const { checkpoint } = await ask(runner);
  const damaged = { ...stored(checkpoint), pauseData: change };
  const refused = await runner.resume(damaged as Checkpoint).catch((error: unknown) => error);
  expect(refused).not.toBeInstanceOf(TypeError);
});
