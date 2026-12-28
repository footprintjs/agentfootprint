/**
 * Security — a person's "no" to a sign-in is final for that question.
 *
 *   paused for a sign-in ──▶ "no" ──▶ something after it fails ──▶ "I signed in" ──▶ refused, and the call never runs
 *
 * The "no" was counted only when the call was settled. When the resume failed before that, for example because the tools
 * could not be listed, the saved question was still open, and the call that the person had refused could run later.
 */
import { describe, expect, it } from 'vitest';

import {
  Agent,
  defineTool,
  graph,
  inMemoryDecisionLedger,
  isPaused,
  Parallel,
  Sequence,
  type DecisionLedger,
  type RunnerPauseOutcome,
} from '../../../src/index.js';
import type { LLMProvider } from '../../../src/provider-contract/types.js';

/** Findings data no findings check accepts. */
const DAMAGED = { _findings: { previous: [{ toolCallId: 'never-was', standing: 'x' }], basis: 5 } };

const calls = (name: string | undefined, args: object = {}): LLMProvider => ({
  name: 'scripted',
  complete: async ({ messages }) => {
    const over = name === undefined || messages.some(({ role }) => role === 'tool');
    return {
      content: over ? 'over' : '',
      toolCalls: over ? [] : [{ id: `${name}-1`, name, args }],
      usage: { input: 1, output: 1 },
      stopReason: over ? 'stop' : 'tool_use',
    };
  },
});

type Trouble = 'none' | 'the findings check refuses the call' | 'the tools cannot be listed';

function world(ledger: DecisionLedger = inMemoryDecisionLedger()) {
  const ran = { look_up: 0, pay: 0 };
  let signedIn = false;
  const tool = (name: 'look_up' | 'pay', more: object = {}) =>
    defineTool({
      name,
      description: name,
      inputSchema: { type: 'object', properties: {} },
      execute: () => {
        ran[name] += 1;
        return 'done';
      },
      ...more,
    } as never);
  const looksUp = (trouble: Trouble) => {
    const builder = Agent.create({
      provider: calls('look_up', DAMAGED),
      model: 'mock',
      decisionLedger: ledger,
      credentials: {
        name: 'vault',
        getCredential: async () =>
          signedIn
            ? { status: 'issued', credential: { kind: 'bearer', token: 'T' } }
            : {
                status: 'authorization-required',
                authorizationUrl: 'https://bank.example/authorize?state=1',
                sessionId: 's1',
              },
      },
    } as never)
      .tool(tool('look_up', { needs: { credential: 'bank' } }))
      .toolProvider({
        id: 'hub',
        list: () => {
          if (trouble === 'the tools cannot be listed') throw new Error('the hub is down');
          return [];
        },
      } as never);
    return (
      trouble === 'the findings check refuses the call' ? builder.findings() : builder
    ).build();
  };
  const plain = () => Agent.create({ provider: calls(undefined), model: 'mock' }).build();
  const pays = () =>
    Agent.create({ provider: calls('pay'), model: 'mock' })
      .tool(tool('pay'))
      .build();
  return { ran, looksUp, plain, pays, signIn: () => void (signedIn = true) };
}

type World = ReturnType<typeof world>;
type Checkpoint = RunnerPauseOutcome['checkpoint'];
interface Resumable {
  run(input: { message: string }): Promise<unknown>;
  resume(checkpoint: Checkpoint, input?: unknown): Promise<unknown>;
}

const PLACES: Record<string, (world: World, trouble: Trouble) => Resumable> = {
  'an agent by itself': ({ looksUp }, trouble) => looksUp(trouble) as never,
  'a Sequence': ({ looksUp, pays }, trouble) =>
    Sequence.create().step('one', looksUp(trouble)).step('pay', pays()).build() as never,
  'a graph': ({ looksUp, pays }, trouble) =>
    graph({
      nodes: [
        { id: 'one', runner: looksUp(trouble) },
        { id: 'pay', runner: pays() },
      ],
      edges: [{ from: 'one', to: 'pay' }],
    }) as never,
  'a Parallel that forgives a failed branch': ({ looksUp, plain, pays }, trouble) =>
    Sequence.create()
      .step(
        'both',
        Parallel.create({ id: 'p' })
          .branch('one', looksUp(trouble))
          .branch('two', plain())
          .mergeOutcomesWithFn(() => 'merged')
          .build(),
      )
      .step('pay', pays())
      .build() as never,
};

async function pausedIn(build: (trouble: Trouble) => Resumable): Promise<Checkpoint> {
  const paused = await build('none').run({ message: 'go' });
  if (!isPaused(paused)) throw new Error('expected a pause');
  return JSON.parse(JSON.stringify(paused.checkpoint)) as Checkpoint;
}

const endOf = (leg: Promise<unknown>) =>
  leg.then(
    (value) => (isPaused(value) ? 'asked again' : 'went on'),
    (error: { reason?: string; cause?: { reason?: string } }) =>
      error.reason ?? error.cause?.reason ?? 'failed',
  );

const NO = { approved: false };

describe.each(Object.entries(PLACES))('a "no" to the sign-in of %s', (_place, build) => {
  it.each(['none', 'the findings check refuses the call', 'the tools cannot be listed'] as const)(
    'is final, trouble after it: %s',
    async (trouble) => {
      const here = world();
      const runner = (now: Trouble) => build(here, now);
      const checkpoint = await pausedIn(runner);

      await endOf(runner(trouble).resume(checkpoint, NO));
      const paid = here.ran.pay;
      here.signIn();

      expect(await endOf(runner('none').resume(checkpoint))).toBe('already-answered');
      expect(await endOf(runner('none').resume(checkpoint, NO))).toBe('already-answered');
      expect(here.ran).toEqual({ look_up: 0, pay: paid });
    },
  );
});

it('a "no" and an "I signed in" at the same time: one of them counts', async () => {
  const here = world();
  const checkpoint = await pausedIn(here.looksUp as never);
  here.signIn();
  const ends = await Promise.all([
    endOf(here.looksUp('none').resume(checkpoint, NO)),
    endOf(here.looksUp('none').resume(checkpoint)),
  ]);
  expect([...ends].sort()).toEqual(['already-answered', 'went on']);
  expect(here.ran.look_up).toBe(ends[0] === 'went on' ? 0 : 1);
});

it('a "no" that the ledger could not take is not counted, and resume() says so', async () => {
  const inner = inMemoryDecisionLedger();
  let down = true;
  const here = world({
    ...inner,
    spend: (...one: Parameters<DecisionLedger['spend']>) => {
      if (down) throw new Error('the ledger is down');
      return inner.spend(...one);
    },
  } as DecisionLedger);
  const checkpoint = await pausedIn(here.looksUp as never);
  await expect(here.looksUp('none').resume(checkpoint, NO)).rejects.toThrow();
  down = false;
  expect(await endOf(here.looksUp('none').resume(checkpoint, NO))).toBe('went on');
  here.signIn();
  expect(await endOf(here.looksUp('none').resume(checkpoint))).toBe('already-answered');
  expect(here.ran.look_up).toBe(0);
});
