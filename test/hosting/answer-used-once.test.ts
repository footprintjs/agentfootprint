/**
 * A stored pause for a missing detail or a sign-in runs its call once — at a door that keeps the pause.
 *
 * Neither question asks for a decision, so no answer names it. The door reads the pause's own record instead
 * (`answeredPause.ts` · `askedRequestOf`). When the resume failed after the answer was used — the model was down
 * after the payment, or the result could not be stored — the stored pause is marked answered: the same answer is
 * refused, also by a server that never saw it used, and the next message continues the conversation. When nothing
 * was used, the pause still waits.
 */
import { describe, expect, it, vi } from 'vitest';

import { Agent, defineTool, inMemoryDecisionLedger, type DecisionLedger } from '../../src/index.js';
import {
  memorySessions,
  standingAgent,
  type DurabilityMode,
  type PendingAsk,
  type SessionLifecycle,
} from '../../src/hosting/index.js';
import { readStoredSession } from '../../src/hosting/answeredPause.js';
import { OUTCOME_NOT_RECORDED } from '../../src/hosting/openCalls.js';
import type { LLMMessage, LLMProvider } from '../../src/provider-contract/types.js';
import { inProcessHost } from './testHost.js';

const usage = { input: 1, output: 1 };

/** Pays when told to pay; then says so. `down` fails the model call that comes after the payment. */
function payingModel(state: { down: boolean }, sent: (readonly LLMMessage[])[]): LLMProvider {
  return {
    name: 'mock',
    complete: async ({ messages }) => {
      sent.push([...messages]);
      const last = messages[messages.length - 1];
      if (last?.role === 'tool') {
        if (state.down) throw new Error('the model is down');
        return { content: 'paid it', toolCalls: [], usage, stopReason: 'stop' };
      }
      return last?.content === 'pay it'
        ? {
            content: '',
            toolCalls: [{ id: 'c1', name: 'pay', args: {} }],
            usage,
            stopReason: 'tool_use',
          }
        : { content: 'noted', toolCalls: [], usage, stopReason: 'stop' };
    },
  };
}

interface World {
  readonly pay: ReturnType<typeof vi.fn>;
  readonly model: { down: boolean };
  readonly sent: (readonly LLMMessage[])[];
  /** `down`: the bank's sign-in service does not answer. */
  readonly bank: { signedIn: boolean; down: boolean; link: string };
}
const newWorld = (): World => ({
  pay: vi.fn(() => 'paid'),
  model: { down: false },
  sent: [],
  bank: { signedIn: false, down: false, link: 'https://bank.example/authorize' },
});

interface Kind {
  readonly gate: 'input' | 'credential';
  /** An agent of a server that starts now: it has a memory of used answers of its own. */
  readonly agent: (world: World, ledger?: DecisionLedger) => ReturnType<typeof build>;
  readonly answer: (asked: PendingAsk) => unknown;
}

const build = (world: World, tool: object, options: object) =>
  Agent.create({ provider: payingModel(world.model, world.sent), model: 'mock', ...options })
    .system('bot')
    .tool(
      defineTool({
        name: 'pay',
        description: 'Pay the invoice',
        execute: world.pay,
        ...tool,
      } as never),
    )
    .build();

const missingDetail: Kind = {
  gate: 'input',
  agent: (world, decisionLedger = inMemoryDecisionLedger()) =>
    build(
      world,
      {
        inputSchema: {
          type: 'object',
          required: ['account'],
          properties: { account: { type: 'string', enum: ['main', 'savings'] } },
        },
        askOrAssume: { account: { ask: 'Which account?', choices: ['main', 'savings'] } },
      },
      { decisionLedger },
    ),
  answer: ({ awaitingInput }) => ({
    requestId: awaitingInput!.requestId,
    values: { [awaitingInput!.fields[0]!.id]: 'savings' },
  }),
};

const signIn: Kind = {
  gate: 'credential',
  agent: (world, decisionLedger = inMemoryDecisionLedger()) =>
    build(
      world,
      { inputSchema: { type: 'object', properties: {} }, needs: { credential: 'bank' } },
      {
        decisionLedger,
        credentials: {
          name: 'vault',
          getCredential: async () => {
            if (world.bank.down) throw new Error('the vault is down');
            return world.bank.signedIn
              ? { status: 'issued', credential: { kind: 'bearer', token: 'T' } }
              : {
                  status: 'authorization-required',
                  authorizationUrl: world.bank.link,
                  sessionId: 's1',
                };
          },
        },
      },
    ),
  answer: () => 'signed in',
};

/** A server over `sessions`, as it starts: nothing in its memory. */
async function serve(
  kind: Kind,
  world: World,
  sessions: SessionLifecycle,
  ledger?: DecisionLedger,
  durability: DurabilityMode = 'exit',
) {
  const host = inProcessHost();
  const agent = kind.agent(world, ledger);
  const handle = await standingAgent({ agent, sessions, host, durability });
  const send = (input: string, decision?: unknown) =>
    host.deliver({ input, sessionId: 's', ...(decision !== undefined && { decision }) });
  return { send, close: () => handle.close() };
}

/** Ask the question, and let the person sign in where that is the question. */
async function asked(server: Awaited<ReturnType<typeof serve>>, world: World) {
  const { awaiting } = await server.send('pay it');
  if (awaiting === undefined) throw new Error('the run did not ask');
  world.bank.signedIn = true;
  return awaiting;
}

describe.each([
  ['a missing detail', missingDetail],
  ['a sign-in', signIn],
])('a stored pause for %s', (_name, kind) => {
  it('is marked answered when the run fails after the payment: also a new server refuses the answer', async () => {
    const world = newWorld();
    const sessions = memorySessions();
    const first = await serve(kind, world, sessions);
    const awaiting = await asked(first, world);
    world.model.down = true;
    expect((await first.send('', kind.answer(awaiting))).error).toContain('the model is down');
    expect(world.pay).toHaveBeenCalledTimes(1);
    const stored = readStoredSession((await sessions.hydrate('s'))!);
    expect(stored.waiting).toBeUndefined();
    expect(stored.answered).toBeDefined();
    await first.close();

    world.model.down = false;
    const restarted = await serve(kind, world, sessions);
    const again = await restarted.send('', kind.answer(awaiting));
    expect(again).toMatchObject({ code: 'ERR_RESUME_DECISION' });
    expect(again.error).toContain('this saved pause was already used');
    expect(world.pay).toHaveBeenCalledTimes(1);

    // The conversation goes on, and says that the outcome of the payment is not known here.
    expect((await restarted.send('is it done?')).output).toBe('noted');
    expect(world.sent[world.sent.length - 1]!.find((m) => m.role === 'tool')?.content).toBe(
      OUTCOME_NOT_RECORDED,
    );
    expect(world.pay).toHaveBeenCalledTimes(1);
    await restarted.close();
  });

  it('is marked answered when the finished run could not be stored', async () => {
    const world = newWorld();
    const inner = memorySessions();
    let failNext = false;
    const sessions: SessionLifecycle = {
      hydrate: (id) => inner.hydrate(id),
      persist: async (id, envelope) => {
        if (failNext) {
          failNext = false;
          throw new Error('the store is down');
        }
        await inner.persist(id, envelope);
      },
    };
    const server = await serve(kind, world, sessions);
    const awaiting = await asked(server, world);
    failNext = true;
    expect((await server.send('', kind.answer(awaiting))).error).toContain('the store is down');
    expect(await server.send('', kind.answer(awaiting))).toMatchObject({
      code: 'ERR_RESUME_DECISION',
    });
    expect(world.pay).toHaveBeenCalledTimes(1);
    await server.close();
  });

  it('is closed when its record was damaged in the store: nothing runs, and the conversation goes on', async () => {
    const world = newWorld();
    const inner = memorySessions();
    const sessions: SessionLifecycle = {
      hydrate: async (id) =>
        JSON.parse(
          JSON.stringify((await inner.hydrate(id)) ?? null).replace(
            /"nonce":"[^"]*"/g,
            '"nonce":"[REDACTED]"',
          ),
        ) ?? undefined,
      persist: (id, envelope) => inner.persist(id, envelope),
    };
    const server = await serve(kind, world, sessions);
    const awaiting = await asked(server, world);
    expect((await server.send('', kind.answer(awaiting))).error).toBeDefined();
    expect((await server.send('is it done?')).output).toBe('noted');
    expect(world.pay).not.toHaveBeenCalled();
    await server.close();
  });

  it('still waits when the answer was not used: the store of used answers was down', async () => {
    const world = newWorld();
    const sessions = memorySessions();
    const memory = inMemoryDecisionLedger();
    let down = true;
    const ledger: DecisionLedger = {
      spend: (id) => {
        if (down) throw new Error('the ledger is down');
        return memory.spend(id);
      },
      isSpent: () => false,
    };
    const server = await serve(kind, world, sessions, ledger);
    const awaiting = await asked(server, world);
    expect((await server.send('', kind.answer(awaiting))).error).toContain('the ledger is down');
    expect(world.pay).not.toHaveBeenCalled();
    expect(readStoredSession((await sessions.hydrate('s'))!).waiting).toBeDefined();
    down = false;
    expect((await server.send('', kind.answer(awaiting))).output).toBe('paid it');
    expect(world.pay).toHaveBeenCalledTimes(1);
    await server.close();
  });
});

describe.each<DurabilityMode>(['exit', 'async', 'sync'])('a sign-in, durability: %s', (mode) => {
  /** A server whose person was asked to sign in, and did not. */
  async function waiting() {
    const world = newWorld();
    const sessions = memorySessions();
    const server = await serve(signIn, world, sessions, undefined, mode);
    const { awaiting } = await server.send('pay it');
    if (awaiting === undefined) throw new Error('the run did not ask');
    const stored = async () => readStoredSession((await sessions.hydrate('s'))!).waiting;
    return { world, server, awaiting, stored, before: (await stored())! };
  }

  it('that is not done yet is asked again and stored: done, the next answer pays once', async () => {
    const { world, server, awaiting, stored, before } = await waiting();
    world.bank.link = 'https://bank.example/authorize?again';
    const again = await server.send('', signIn.answer(awaiting));
    expect(again.error).toBeUndefined();
    // The question as it was, with the link that works now.
    expect(JSON.stringify(again.awaiting)).toContain('?again');
    expect(JSON.stringify(again.awaiting).replace('?again', '')).toBe(JSON.stringify(awaiting));
    expect(await stored()).toMatchObject({
      pending: again.awaiting,
      conversation: before.conversation,
    });
    expect(world.sent).toHaveLength(1);
    expect(world.pay).not.toHaveBeenCalled();

    world.bank.signedIn = true;
    expect((await server.send('', signIn.answer(awaiting))).output).toBe('paid it');
    expect(world.pay).toHaveBeenCalledTimes(1);
    expect((await server.send('is it done?')).output).toBe('noted');
    await server.close();
  });

  it('that cannot be checked is an error, and the stored question stays as it was', async () => {
    const { world, server, awaiting, stored, before } = await waiting();
    world.bank.signedIn = true;
    world.bank.down = true;
    const refused = await server.send('', signIn.answer(awaiting));
    expect(refused.error).toContain("the sign-in for 'bank' could not be checked");
    expect(refused.error).not.toContain('the vault is down');
    expect(await stored()).toEqual(before);
    expect(world.sent).toHaveLength(1);

    world.bank.down = false;
    expect((await server.send('', signIn.answer(awaiting))).output).toBe('paid it');
    expect(world.pay).toHaveBeenCalledTimes(1);
    await server.close();
  });

  it('answered with a "no" is over: nothing is paid, and the conversation goes on', async () => {
    const { world, server, stored } = await waiting();
    const { output } = await server.send('', { approved: false, note: 'not today' });
    expect(output).toContain('paid it'); // The words of this test's model. It read the "no":
    const read = world.sent[1]!.filter(({ role }) => role === 'tool');
    expect(read.map(({ content }) => content)).toEqual([expect.stringContaining('not today')]);
    expect(await stored()).toBeUndefined();
    world.bank.signedIn = true;
    expect(await server.send('', signIn.answer({} as never))).toMatchObject({
      code: 'ERR_NO_PENDING_ASK',
    });
    expect((await server.send('is it done?')).output).toBe('noted');
    expect(world.pay).not.toHaveBeenCalled();
    await server.close();
  });
});

it('a "no" to a sign-in is kept as a "no" when the run fails after it', async () => {
  const world = newWorld();
  const server = await serve(signIn, world, memorySessions());
  await server.send('pay it');
  world.model.down = true;
  const failed = await server.send('', { approved: false, note: 'not today' });
  expect(failed.error).toContain('the model is down');

  world.model.down = false;
  expect((await server.send('is it done?')).output).toBe('noted');
  // The model reads that the person declined, and not that the payment may have run.
  const read = world.sent[world.sent.length - 1]!.filter(({ role }) => role === 'tool');
  expect(read.map(({ content }) => content)).toEqual([
    expect.stringContaining('declined by human'),
  ]);
  expect(world.pay).not.toHaveBeenCalled();
  await server.close();
});

it('a wrong value leaves the stored question open', async () => {
  const world = newWorld();
  const sessions = memorySessions();
  const server = await serve(missingDetail, world, sessions);
  const awaiting = await asked(server, world);
  const right = missingDetail.answer(awaiting) as { requestId: string; values: object };
  const wrong = { ...right, values: { [Object.keys(right.values)[0]!]: 'unknown' } };
  expect((await server.send('', wrong)).error).toBeDefined();
  expect(readStoredSession((await sessions.hydrate('s'))!).waiting).toBeDefined();
  expect((await server.send('', right)).output).toBe('paid it');
  expect(world.pay).toHaveBeenCalledTimes(1);
  await server.close();
});
