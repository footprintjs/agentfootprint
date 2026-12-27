/**
 * A sign-in is missing, the model was told, and it asks the person a plain question instead. The person answers, and
 * the turn ends with `CredentialConsentRequiredError`. The answer was read, so the turn is over: at every door that
 * keeps the question, the conversation goes on with the next message (`src/hosting/finishedQuestion.ts`).
 *
 * After any other failure the question still waits, and the same answer can be given again.
 */
import { describe, expect, it, vi } from 'vitest';

import { agUi } from '../../src/ag-ui/adapter.js';
import { readStoredSession } from '../../src/hosting/answeredPause.js';
import { readPausedRun } from '../../src/hosting/envelope.js';
import { ANSWER_NOT_KEPT } from '../../src/hosting/finishedQuestion.js';
import {
  memorySessions,
  standingAgent,
  streamHandler,
  type DurabilityMode,
  type PendingAsk,
  type SessionLifecycle,
} from '../../src/hosting/index.js';
import {
  Agent,
  askHuman,
  defineTool,
  graph,
  Parallel,
  requestInput,
  Sequence,
} from '../../src/index.js';
import type { LLMMessage } from '../../src/provider-contract/types.js';
import { inProcessHost } from './testHost.js';

/** The code that the AG-UI guide's page lets an interrupt go on. */
const NOTHING_WAITS = /ERR_NO_PENDING_ASK/;

const SECRET = 'https://bank.example/authorize?state=SECRET';

/** `later`: the tool that needs the sign-in is called after the question, not before it. */
const newWorld = (later = false) => ({
  form: false,
  later,
  signedIn: false,
  modelDown: false,
  onLastCall: undefined as (() => void) | undefined,
  sent: [] as (readonly LLMMessage[])[],
  ran: [] as string[],
  sessions: memorySessions() as SessionLifecycle,
});
type World = ReturnType<typeof newWorld>;

/** Told to go, the model calls its tools, one after the other, and then answers. It notes any other message. */
function agentOf(world: World, order = world.later ? ['ask', 'look_up'] : ['look_up', 'ask']) {
  const tool = (name: string, more: object) =>
    defineTool({
      name,
      description: name,
      inputSchema: { type: 'object', properties: {} },
      ...more,
    } as never);
  return Agent.create({
    provider: {
      name: 'mock',
      complete: async ({ messages }) => {
        world.sent.push([...messages]);
        const said = (content: string, call?: string) => ({
          content,
          toolCalls: call === undefined ? [] : [{ id: `${call}-1`, name: call, args: {} }],
          usage: { input: 1, output: 1 },
          stopReason: call === undefined ? ('stop' as const) : ('tool_use' as const),
        });
        const last = messages[messages.length - 1]!;
        if (last.role !== 'tool')
          return last.content.includes('go') ? said('', order[0]) : said('noted');
        const next = order[order.indexOf(last.toolName!) + 1];
        if (next !== undefined) return said('', next);
        world.onLastCall?.();
        if (world.modelDown) throw new Error('the model is down');
        return said('all done');
      },
    },
    model: 'mock',
    onAuthorizationRequired: 'tell-model',
    credentials: {
      name: 'vault',
      getCredential: async () =>
        world.signedIn
          ? { status: 'issued', credential: { kind: 'bearer', token: 'T' } }
          : { status: 'authorization-required', authorizationUrl: SECRET, sessionId: 's1' },
    } as never,
  })
    .system('bot')
    .tool(
      tool('look_up', {
        needs: { credential: 'bank' },
        execute: async () => {
          world.ran.push('look_up');
          return 'found';
        },
      }),
    )
    .tool(
      tool('ask', {
        execute: async () =>
          world.form
            ? requestInput({ id: 'f', question: 'Year?', fields: [{ id: 'year', type: 'number' }] })
            : askHuman({ question: 'Which one?' }),
      }),
    )
    .tool(tool('pay', { execute: async () => (world.ran.push('pay'), 'paid') }))
    .build();
}

/** What a door told its caller. */
interface Told {
  readonly asked: boolean;
  readonly failed: boolean;
  readonly text: string;
}
interface Door {
  say(message: string): Promise<Told>;
  answer(value: unknown, signal?: AbortSignal): Promise<Told>;
  close(): Promise<void>;
}

const standing =
  (durability: DurabilityMode, order?: string[]) =>
  async (world: World): Promise<Door> => {
    const host = inProcessHost();
    const agentFactory = () => agentOf(world, order);
    const handle = await standingAgent({
      agentFactory,
      sessions: world.sessions,
      host,
      durability,
    });
    const send = async (input: string, decision?: unknown, signal?: AbortSignal): Promise<Told> => {
      const reply = await host.deliver({ input, sessionId: 's', decision, signal });
      return {
        asked: reply.awaiting !== undefined,
        failed: reply.error !== undefined,
        text: `${reply.output ?? ''}${reply.error ?? ''}${reply.code ?? ''}`,
      };
    };
    return {
      say: (message) => send(message),
      answer: (value, signal) => send('', value, signal),
      close: () => handle.close(),
    };
  };

const streaming =
  (build: (world: World) => unknown) =>
  async (world: World): Promise<Door> => {
    const post = streamHandler({
      agent: () => build(world) as never,
      adapter: agUi(),
      threads: { bind: ({ conversation }) => ({ sessionId: conversation }) },
      sessions: world.sessions,
      heartbeatMs: 0,
    });
    let interruptId = '';
    let runs = 0;
    const send = async (more: object, signal?: AbortSignal): Promise<Told> => {
      runs += 1;
      const body = { threadId: 's', runId: `r${runs}`, tools: [], context: [], state: {}, ...more };
      const response = await post(
        new Request('http://test/ag-ui', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
          signal: signal ?? null,
        }),
      );
      const text = await response.text().catch(() => 'RUN_ERROR');
      const asked = /"interrupts":\[\{"id":"([^"]+)"/.exec(text)?.[1];
      if (asked !== undefined) interruptId = asked;
      return {
        asked: asked !== undefined,
        failed: !response.ok || text.includes('RUN_ERROR'),
        text,
      };
    };
    return {
      say: (content) => send({ messages: [{ id: `m${runs}`, role: 'user', content }] }),
      answer: (payload, signal) =>
        send({ messages: [], resume: [{ interruptId, status: 'resolved', payload }] }, signal),
      close: async () => undefined,
    };
  };

const flows = {
  'a Sequence': (world: World) => Sequence.create().step('a', agentOf(world)).build(),
  'a Parallel': (world: World) =>
    Parallel.create()
      .branch('a', agentOf(world))
      .branch('b', Agent.create({ provider: quiet, model: 'mock' }).system('bot').build())
      .mergeWithFn((results) => JSON.stringify(results))
      .build(),
  'a Parallel, the question beside it': (world: World) =>
    Parallel.create()
      .branch('a', agentOf(world, ['look_up']))
      .branch('b', agentOf(world, ['ask']))
      .mergeWithFn((results) => JSON.stringify(results))
      .build(),
  'a graph, the question beside it': (world: World) =>
    graph({
      nodes: [
        { id: 'a', runner: agentOf(world, ['look_up']) },
        { id: 'b', runner: agentOf(world, ['ask']) },
      ],
      edges: [],
    }),
  // Its error says `unknown error`, so only the saved question shows that a sign-in is missing.
  'a flow of flows': (world: World) =>
    Sequence.create()
      .step(
        'both',
        Parallel.create()
          .branch('a', Sequence.create().step('a', agentOf(world)).build())
          .branch('b', Agent.create({ provider: quiet, model: 'mock' }).system('bot').build())
          .mergeWithFn((results) => JSON.stringify(results))
          .build(),
      )
      .build(),
};
const quiet = {
  name: 'mock',
  complete: async () => ({
    content: 'noted',
    toolCalls: [],
    usage: { input: 1, output: 1 },
    stopReason: 'stop' as const,
  }),
};

const doors: readonly (readonly [string, (world: World) => Promise<Door>])[] = [
  ['standingAgent', standing('exit')],
  ["standingAgent, durability: 'async'", standing('async')],
  ["standingAgent, durability: 'sync'", standing('sync')],
  ['streamHandler', streaming(agentOf)],
  ...Object.entries(flows).map(
    ([name, build]) => [`streamHandler with ${name}`, streaming(build)] as const,
  ),
];

describe.each(doors)('at %s', (name, open) => {
  const agentAlone = !name.includes(' with ');

  // In a flow of flows nothing shows the second case: another answer runs that turn again, as it always did. And a
  // question in another branch is neither before nor after.
  const cases = [
    ['before the question', false],
    ['after the question', true],
  ] as const;
  it.each(/a flow of flows|beside it/.test(name) ? cases.slice(0, 1) : cases)(
    'a sign-in found missing %s: the conversation goes on',
    async (_when, later) => {
      const world = newWorld(later);
      const door = await open(world);
      expect((await door.say('go')).asked).toBe(true);
      const ended = await door.answer('the first');
      expect(ended).toMatchObject({ asked: false, failed: true });
      expect(ended.text).not.toContain('SECRET');
      expect(readStoredSession((await world.sessions.hydrate('s'))!).waiting).toBeUndefined();

      // The question is over, for this answer and for every other one.
      const calls = world.sent.length;
      const again = await door.answer('the first');
      expect(again).toMatchObject({ failed: true, text: expect.stringMatching(NOTHING_WAITS) });
      expect(world.sent).toHaveLength(calls);

      expect(await door.say('hello there')).toMatchObject({ asked: false, failed: false });
      expect(world.ran).toEqual([]);
      if (agentAlone) {
        const heard = world.sent[world.sent.length - 1]!;
        const calls = heard.flatMap(({ toolCalls }) => toolCalls ?? []).map(({ id }) => id);
        const results = heard.filter(({ role }) => role === 'tool').map((one) => one.toolCallId);
        // Every call has one result, so a provider takes the conversation.
        expect(results.sort()).toEqual(calls.sort());
      }
      await door.close();
    },
  );

  it('after any other failure the question still waits, and the same answer goes through', async () => {
    const world = newWorld();
    world.signedIn = true;
    const door = await open(world);
    expect((await door.say('go')).asked).toBe(true);
    world.modelDown = true;
    expect((await door.answer('the first')).failed).toBe(true);
    world.modelDown = false;
    if (!name.includes('durability')) {
      expect((await door.say('hello there')).failed).toBe(true);
      expect(await door.answer('the first')).toMatchObject({ asked: false, failed: false });
    }
    await door.close();
  });
});

// The sign-in was missing before the question, and the resume fails for another reason. A member that misses it itself
// can still do better with the same answer.
const retries = doors.filter(([name]) => !/durability|a flow of flows|beside it/.test(name));
describe.each(retries)(
  'at %s, with a sign-in that was missing before the question',
  (name, open) => {
    it.each([
      ['the model is down', (world: World) => void (world.modelDown = true)],
      ['the person leaves', (world: World, leave: () => void) => void (world.onLastCall = leave)],
    ] as const)('%s: the question waits, and the same answer goes through', async (_why, fail) => {
      const world = newWorld();
      const door = await open(world);
      expect((await door.say('go')).asked).toBe(true);
      const page = new AbortController();
      fail(world, () => page.abort());
      await door.answer('the first', page.signal);
      await vi.waitFor(() => expect(world.sent.length).toBeGreaterThan(2));
      Object.assign(world, { modelDown: false, onLastCall: undefined, signedIn: true });
      expect(readStoredSession((await world.sessions.hydrate('s'))!).waiting).toBeDefined();
      const again = await door.answer('the first');
      expect(again.text).not.toMatch(NOTHING_WAITS);
      await door.close();
    });

    // A flow hands the answer to its member unchecked, so there the turn goes on to its end.
    it.skipIf(name.includes(' with '))(
      'a value that the question does not take: it waits',
      async () => {
        const world = newWorld();
        world.form = true;
        const door = await open(world);
        expect((await door.say('go')).asked).toBe(true);
        const { checkpoint } = readPausedRun((await world.sessions.hydrate('s'))!);
        const { requestId } = (checkpoint.pauseData as PendingAsk).awaitingInput!;
        const refused = await door.answer({ requestId, values: { year: 'not a number' } });
        expect(refused.failed).toBe(true);
        expect(readStoredSession((await world.sessions.hydrate('s'))!).waiting).toBeDefined();
        const taken = await door.answer({ requestId, values: { year: 2026 } });
        expect(taken.text).toMatch(/Authorization required|RUN_ERROR/);
        expect(taken.text).not.toMatch(NOTHING_WAITS);
        await door.close();
      },
    );
  },
);

describe('the closed question', () => {
  it('tells the model that the answer was not kept, and that a tool may have run after it', async () => {
    const world = newWorld();
    const door = await standing('exit', ['look_up', 'ask', 'pay'])(world);
    await door.say('go');
    await door.answer('the first');
    expect(world.ran).toEqual(['pay']);
    await door.say('hello there');
    const heard = world.sent[world.sent.length - 1]!;
    // The conversation goes on from the question, so nothing in it shows the payment.
    expect(JSON.stringify(heard)).not.toContain('pay-1');
    expect(heard.find(({ toolCallId }) => toolCallId === 'ask-1')?.content).toBe(ANSWER_NOT_KEPT);
    expect(ANSWER_NOT_KEPT).toMatch(
      /other tools may have run.*it may already have happened and ask them to check/,
    );
    await door.close();
  });

  it('leaves another question that was stored meanwhile alone', async () => {
    const world = newWorld();
    const inner = world.sessions;
    const door = await standing('exit')(world);
    await door.say('go');
    const mine = await inner.hydrate('s');
    // Another server went on with the conversation, and it asked again.
    const elsewhere = newWorld();
    const other = await standing('exit')(elsewhere);
    await other.say('go');
    const newer = await elsewhere.sessions.hydrate('s');
    let reads = 0;
    world.sessions = {
      hydrate: async () => ((reads += 1) === 1 ? mine : newer),
      persist: vi.fn(),
    } as never;
    const late = await standing('exit')(world);
    expect((await late.answer('the first')).failed).toBe(true);
    expect(world.sessions.persist).not.toHaveBeenCalled();
    await Promise.all([door.close(), other.close(), late.close()]);
  });

  it('says so on the console when the store refuses, and the run’s own error is still the reply', async () => {
    const world = newWorld();
    const inner = world.sessions;
    let down = false;
    world.sessions = {
      hydrate: (id) => inner.hydrate(id),
      persist: async (id, envelope) => {
        if (down) throw new Error('the store is down');
        return inner.persist(id, envelope);
      },
    };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const door = await standing('exit')(world);
    await door.say('go');
    down = true;
    expect((await door.answer('the first')).text).toContain("Authorization required for 'bank'");
    expect(warn.mock.calls.flat().join()).toContain('could not be closed in the session store');
    warn.mockRestore();
    await door.close();
  });
});
