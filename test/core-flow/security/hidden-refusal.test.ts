/**
 * Security — the reason of a refusal that the app hides is hidden in the report of a composition as well.
 *
 *   a member is refused, with a reason ──▶ a Parallel or a graph() reports its failed members, and quotes the reason
 *
 * The app's `redact` names the reason on the member's own state. The report is another text, in another stage, and it
 * is stored with the error of that stage and with the error of the composition around it. Only the caller of a
 * composition that runs by itself gets the whole error: that one is thrown, and no record holds it.
 */
import { inspect } from 'node:util';

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  Agent,
  defineTool,
  deny,
  graph,
  Parallel,
  Sequence,
  type Runner,
} from '../../../src/index.js';
import type { LLMProvider } from '../../../src/provider-contract/types.js';

const SECRET = 'SECRET_REASON';
type AnyRunner = Runner<never, unknown>;

const says = (content: string, tool?: string): LLMProvider => ({
  name: 'mock',
  complete: async ({ messages }) => {
    const asks = tool !== undefined && !messages.some(({ role }) => role === 'tool');
    return {
      content: asks ? '' : content,
      toolCalls: asks ? [{ id: 't', name: tool, args: {} }] : [],
      usage: { input: 1, output: 1 },
      stopReason: asks ? 'tool_use' : 'stop',
    };
  },
});
const plain = (name: string) =>
  Agent.create({ provider: says(name), model: 'mock' }).build() as unknown as AnyRunner;

/** A member that is refused, and the names under which its state holds the reason. */
const REFUSED = {
  'a denied answer': {
    keys: ['messageDeniedReason', 'middlewareDecisions'],
    build: (options: object) =>
      Agent.create({ provider: says('hello'), model: 'mock', ...options } as never)
        .act({ output: [{ name: 'gate', onMessage: () => deny(`because ${SECRET}`) }] } as never)
        .build(),
  },
  'a denied request': {
    keys: ['messageDeniedReason', 'middlewareDecisions'],
    build: (options: object) =>
      Agent.create({ provider: says('hello'), model: 'mock', ...options } as never)
        .act({ input: [{ name: 'gate', onMessage: () => deny(`because ${SECRET}`) }] } as never)
        .build(),
  },
  'a stop by a permission rule': {
    keys: ['policyHaltReason'],
    build: (options: object) =>
      Agent.create({
        provider: says('hello', 'pay'),
        model: 'mock',
        permissionChecker: {
          name: 'rules',
          check: () => ({ result: 'halt', reason: `because ${SECRET}`, tellLLM: 'no' }),
        },
        ...options,
      } as never)
        .tool(
          defineTool({
            name: 'pay',
            description: 'pays',
            inputSchema: { type: 'object', properties: {} },
            execute: () => 'paid',
          } as never),
        )
        .build(),
  },
} as const;

/** What the engine tells a recorder: each hook that a flow can fire. */
const HOOKS = [
  'onRunStart',
  'onRunEnd',
  'onRunFailed',
  'onStageStart',
  'onStageEnd',
  'onStageExecuted',
  'onRead',
  'onWrite',
  'onCommit',
  'onNext',
  'onDecision',
  'onSelected',
  'onFork',
  'onLoop',
  'onBreak',
  'onError',
  'onSubflowEntry',
  'onSubflowExit',
  'onSubflowRegistered',
  'onPause',
  'onResume',
  'onEmit',
  'onAttempt',
  'onStageRetry',
];

/** The compositions that report their failed members themselves. */
const REPORTS: Record<string, (member: AnyRunner) => AnyRunner> = {
  'a Parallel': (member) =>
    Parallel.create({ id: 'inner' })
      .branch('a', member)
      .branch('b', plain('b'))
      .mergeWithFn(() => 'merged')
      .build() as unknown as AnyRunner,
  'a Parallel with a required branch': (member) =>
    Parallel.create({ id: 'inner' })
      .branch('a', member, { required: true })
      .branch('b', plain('b'))
      .mergeOutcomesWithFn(() => 'merged')
      .build() as unknown as AnyRunner,
  'a graph()': (member) =>
    graph({
      id: 'inner',
      nodes: [
        { id: 'a', runner: member },
        { id: 'b', runner: plain('b') },
        { id: 'c', runner: plain('c'), join: () => ({ message: 'both' }) },
      ],
      edges: [
        { from: 'a', to: 'c' },
        { from: 'b', to: 'c' },
      ],
    } as never) as unknown as AnyRunner,
};

/** A composition that hands what its failed members said to the app, and the app throws it. */
const throwing = (member: AnyRunner) =>
  Parallel.create({ id: 'inner' })
    .branch('a', member)
    .branch('b', plain('b'))
    .mergeOutcomesWithFn(({ a }) => {
      throw new Error(`the app says: ${a?.ok === false ? a.error : 'fine'}`);
    })
    .build() as unknown as AnyRunner;

/** A composition that goes on without its failed members. */
const tolerant = (member: AnyRunner) =>
  Parallel.create({ id: 'outer' })
    .branch('x', member)
    .branch('y', plain('y'))
    .mergeOutcomesWithFn(() => 'went on')
    .build() as unknown as AnyRunner;

const everything = (value: unknown) =>
  inspect(value, { depth: null, showHidden: true, maxArrayLength: null, maxStringLength: null });

/** Runs `runner` once. `kept` is all that somebody else than the caller can read. */
async function runOnce(runner: AnyRunner) {
  const kept: Record<string, unknown[]> = { console: [], events: [], recorder: [] };
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const)
    vi.spyOn(console, method).mockImplementation((...line) => void kept.console!.push(line));
  runner.on('*', (event) => void kept.events!.push(event));
  const listen = (event: unknown) => void kept.recorder!.push(event);
  runner.attach({ id: 'raw', ...Object.fromEntries(HOOKS.map((hook) => [hook, listen])) });
  const ended = await runner.run({ message: 'go' } as never).catch((error: unknown) => error);
  const reader = runner as unknown as { getSnapshot(options: object): unknown };
  kept.snapshot = [reader.getSnapshot({ redact: true })];
  return { ended, kept };
}

afterEach(() => void vi.restoreAllMocks());

describe.each(Object.entries(REFUSED))('%s, whose reason the app hides', (_what, refused) => {
  const member = (hidden: boolean) =>
    refused.build(hidden ? { redact: { keys: refused.keys } } : {}) as unknown as AnyRunner;

  it.each([
    ['by itself', (one: AnyRunner) => one],
    ['in a merge that throws it', throwing],
    ['in a merge that throws it, in another one', (one: AnyRunner) => tolerant(throwing(one))],
  ])('is hidden in every record, and reaches the caller: %s', async (how, build) => {
    const { ended, kept } = await runOnce(build(member(true)));
    for (const [name, record] of Object.entries(kept))
      expect(everything(record), `${name} has the reason`).not.toContain(SECRET);
    if (how !== 'in a merge that throws it, in another one')
      expect(everything(ended)).toContain(SECRET);
  });

  describe.each(Object.entries(REPORTS))('in %s', (_where, around) => {
    it.each([
      ['by itself', around],
      ['in a composition that goes on', (one: AnyRunner) => tolerant(around(one))],
      [
        'in a sequence',
        (one: AnyRunner) =>
          Sequence.create().step('first', around(one)).build() as unknown as AnyRunner,
      ],
      ['in a composition of its kind', (one: AnyRunner) => around(around(one))],
    ])('is hidden in every record: %s', async (_how, build) => {
      const { kept } = await runOnce(build(member(true)));
      for (const [name, record] of Object.entries(kept))
        expect(everything(record), `${name} has the reason`).not.toContain(SECRET);
      // The record still says that the member failed.
      expect(everything(kept.snapshot)).toContain('stageExecutionError');
    });

    it('reaches the caller, whole', async () => {
      const { ended } = await runOnce(around(member(true)));
      expect(ended).toBeInstanceOf(Error);
      expect((ended as Error).message).toContain(SECRET);
      expect((ended as Error).cause).toBeInstanceOf(Error);
    });

    it('is in the record when the app hides nothing', async () => {
      const { ended, kept } = await runOnce(tolerant(around(member(false))));
      expect(ended).toBe('went on');
      expect(everything(kept.snapshot)).toContain(SECRET);
    });
  });
});

describe('the mark of a refused member', () => {
  const readsOfTheMark = (kept: Record<string, unknown[]>) =>
    kept.recorder!.filter((event) => (event as { key?: unknown }).key === 'childRefusals');

  it('is not read by a merge when no member failed', async () => {
    const { ended, kept } = await runOnce(tolerant(plain('x')));
    expect(ended).toBe('went on');
    expect(readsOfTheMark(kept)).toEqual([]);
  });

  it('is read by a merge that goes on without the member', async () => {
    const { ended, kept } = await runOnce(tolerant(REFUSED['a denied answer'].build({}) as never));
    expect(ended).toBe('went on');
    expect(readsOfTheMark(kept)).not.toEqual([]);
  });
});
