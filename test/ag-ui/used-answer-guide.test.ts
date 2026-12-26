/**
 * The AG-UI guide's way to send an answer, run word for word.
 *
 * An approval, a missing detail and a sign-in are used once. The official client keeps their interrupt after every
 * failed run, so a page whose answer was used has to let it go, or it can never send another message. The guide
 * (`docs-next/content/docs/infrastructure/ag-ui.mdx`, "When the run fails after an answer was used") shows the code
 * for that. It is read out of the page and run here, with the official client, at both hosts. It must let the
 * interrupt go when nothing waits any more, and only then: an answer that was not used keeps its question.
 */
import { readFileSync } from 'node:fs';

import { HttpAgent } from '@ag-ui/client';
import { afterEach, describe, expect, it } from 'vitest';

import { agUi } from '../../src/ag-ui/adapter.js';
import { readPausedRun } from '../../src/hosting/envelope.js';
import {
  httpHost,
  jsonWire,
  memorySessions,
  protocolRoute,
  standingAgent,
  streamHandler,
  type DurabilityMode,
} from '../../src/hosting/index.js';
import { Agent, defineTool, inMemoryDecisionLedger, Sequence } from '../../src/index.js';
import type { LLMMessage, LLMProvider } from '../../src/provider-contract/types.js';

const HEADING = '### When the run fails after an answer was used\n';

/** The one code block of the guide's section. */
function guideCode(): string {
  const page = readFileSync(
    new URL('../../docs-next/content/docs/infrastructure/ag-ui.mdx', import.meta.url),
    'utf8',
  );
  const [section] = page.slice(page.indexOf(HEADING) + HEADING.length).split('\n## ');
  const blocks = [...section!.matchAll(/```ts\n([\s\S]*?)```/g)].map((match) => match[1]!);
  expect(blocks).toHaveLength(1);
  return blocks[0]!;
}

type Resume = NonNullable<NonNullable<Parameters<HttpAgent['runAgent']>[0]>['resume']>[number];

const AsyncFunction = (async () => undefined).constructor as new (...source: string[]) => (
  agent: HttpAgent,
  answer: Resume,
) => Promise<void>;
const answerAsTheGuideSays = new AsyncFunction('agent', 'answer', guideCode());

const usage = { input: 1, output: 1 };

function newWorld() {
  return {
    paid: [] as string[],
    signedIn: false,
    /** The bank's sign-in service does not answer. */
    vaultDown: false,
    /** Fails the model call that comes after a tool ran. */
    modelDown: false,
    sessions: memorySessions(),
  };
}
type World = ReturnType<typeof newWorld>;

/** Calls its tool when told to pay, then says `after`; to any other message it says "noted". */
function model(world: World, tool = 'pay', after = 'noted'): LLMProvider {
  return {
    name: 'mock',
    complete: async ({ messages }) => {
      const last = messages[messages.length - 1] as LLMMessage;
      if (last.role === 'tool' && world.modelDown) throw new Error('the model is down');
      const answered = (content: string) =>
        ({ content, toolCalls: [], usage, stopReason: 'stop' } as const);
      if (last.role === 'tool') return answered(after);
      if (!last.content.includes('Pay it')) return answered('noted');
      return {
        content: '',
        toolCalls: [{ id: 'c1', name: tool, args: {} }],
        usage,
        stopReason: 'tool_use',
      };
    },
  };
}

const vaultOf = (world: World) =>
  ({
    name: 'vault',
    getCredential: async () => {
      if (world.vaultDown) throw new Error('the vault is down');
      return world.signedIn
        ? { status: 'issued', credential: { kind: 'bearer', token: 'T' } }
        : {
            status: 'authorization-required',
            authorizationUrl: 'https://bank.example/authorize',
            sessionId: 's1',
          };
    },
  } as never);

/** An agent that pays once its question is answered. It remembers used answers for itself alone. */
const payer = (world: World, question: object) =>
  Agent.create({
    provider: model(world),
    model: 'mock',
    credentials: vaultOf(world),
    decisionLedger: inMemoryDecisionLedger(),
  })
    .system('bot')
    .tool(
      defineTool({
        name: 'pay',
        description: 'Pay the invoice.',
        inputSchema: { type: 'object', properties: {} },
        execute: async () => {
          world.paid.push('invoice');
          return 'paid';
        },
        ...question,
      } as never),
    )
    .build();

interface Question {
  readonly tool: object;
  readonly payload: (world: World) => Promise<unknown>;
}

const approval: Question = {
  tool: { checkIn: 'always' },
  payload: async () => ({ approved: true, by: 'sam', at: 1 }),
};
const missingDetail: Question = {
  tool: {
    inputSchema: {
      type: 'object',
      required: ['account'],
      properties: { account: { type: 'string', enum: ['main', 'savings'] } },
    },
    askOrAssume: { account: { ask: 'Which account?', choices: ['main', 'savings'] } },
  },
  // The interrupt names no field: a real page gets the question from its app, as here.
  payload: async ({ sessions }) => {
    const { awaitingInput } = readPausedRun(await sessions.hydrate('chat')).pending;
    return {
      requestId: awaitingInput!.requestId,
      values: { [awaitingInput!.fields[0]!.id]: 'savings' },
    };
  },
};
const signIn: Question = {
  tool: { needs: { credential: 'bank' } },
  payload: async () => 'signed in',
};
const open: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
});

type Transport = typeof fetch;
/** A door that serves runners from `build`: how the official client reaches it. */
type Door = (world: World, build: () => object) => Promise<{ url: string; send: Transport }>;

const streamDoor: Door = async (world, build) => {
  const handle = streamHandler({
    agent: build as never,
    adapter: agUi(),
    threads: { bind: ({ conversation }) => ({ sessionId: conversation }) },
    sessions: world.sessions,
    heartbeatMs: 0,
  });
  return {
    url: 'http://localhost/ag-ui',
    send: (url, init) => handle(new Request(url, init)),
  };
};

const standingDoor =
  (durability: DurabilityMode): Door =>
  async (world, build) => {
    const handle = await standingAgent({
      host: httpHost({
        name: 'test',
        wire: jsonWire,
        invokePath: '/invoke',
        healthPath: '/health',
        hostname: '127.0.0.1',
        port: 0,
        protocols: [protocolRoute({ path: '/ag-ui', adapter: agUi() })],
      }),
      sessions: world.sessions,
      agentFactory: build as never,
      durability,
    });
    open.push(() => handle.close());
    return { url: `${handle.url}/ag-ui`, send: fetch };
  };

/** A page over `door`, with its question asked. */
async function asked(door: Door, question: Question, build = payer) {
  const world = newWorld();
  const { url, send } = await door(world, () => build(world, question.tool));
  /** Loses the reply of the next request, after the server finished it. */
  let loseReply = false;
  const agent = new HttpAgent({
    url,
    threadId: 'chat',
    fetch: async (to, init) => {
      const response = await send(to, init);
      if (!loseReply) return response;
      loseReply = false;
      await response.text();
      throw new Error('the connection was lost');
    },
  });
  /** The code of every run that ended in `RUN_ERROR`. */
  const codes: (string | undefined)[] = [];
  agent.subscribe({ onRunErrorEvent: ({ event }) => void codes.push(event.code) });
  let sent = 0;
  /** Send a message. What the page shows last then: a flow has no `result` of its own. */
  const say = async (content: string) => {
    agent.addMessage({ id: `u${(sent += 1)}`, role: 'user', content });
    await agent.runAgent();
    const last = agent.messages[agent.messages.length - 1];
    return last?.role === 'assistant' ? last.content : undefined;
  };
  await say('Pay it');
  expect(agent.pendingInterrupts).toHaveLength(1);
  const answer: Resume = {
    interruptId: agent.pendingInterrupts[0]!.id,
    status: 'resolved',
    payload: await question.payload(world),
  };
  return {
    world,
    agent,
    codes,
    say,
    answer,
    loseNextReply: () => {
      loseReply = true;
    },
  };
}

const doors: readonly (readonly [string, Door])[] = [
  ['streamHandler', streamDoor],
  ['standingAgent', standingDoor('exit')],
  ["standingAgent, durability: 'async'", standingDoor('async')],
  ["standingAgent, durability: 'sync'", standingDoor('sync')],
];
const questions: readonly (readonly [string, Question])[] = [
  ['an approval', approval],
  ['a missing detail', missingDetail],
  ['a sign-in', signIn],
];

/** Two agents behind one door: the first looks the invoice up behind a sign-in, the second pays what it hands over. */
const flow: typeof payer = ((world: World, question: object) =>
  Sequence.create()
    .step(
      'look-up',
      Agent.create({
        // Never down: only the paying agent's model fails.
        provider: model(newWorld(), 'look_up', 'Pay it'),
        model: 'mock',
        credentials: vaultOf(world),
        decisionLedger: inMemoryDecisionLedger(),
      })
        .system('bot')
        .tool(
          defineTool({
            name: 'look_up',
            description: 'Look the invoice up at the bank.',
            inputSchema: { type: 'object', properties: {} },
            execute: async () => 'invoice 7',
            ...question,
          } as never),
        )
        .build(),
    )
    .step('pay', payer(world, {}))
    .build()) as never;

describe.each(doors)('the guide’s code at %s', (name, door) => {
  it.each(questions)(
    'lets %s go once its answer was used: one payment, and the person can go on',
    async (_question, question) => {
      const { world, agent, codes, say, answer } = await asked(door, question);
      world.signedIn = true;
      world.modelDown = true;
      await answerAsTheGuideSays(agent, answer);
      expect(world.paid).toEqual(['invoice']);
      // The run failed, and the client cannot know yet that the answer was used.
      expect(agent.pendingInterrupts).toHaveLength(1);

      world.modelDown = false;
      // The guide's table: how this host says that nothing waits any more.
      const told = await agent.runAgent({ resume: [answer] }).then(() => codes.pop(), String);
      expect(told).toMatch(
        name === 'streamHandler' ? /409[^]*ERR_RESUME_DECISION/ : /^ERR_NO_PENDING_ASK$/,
      );
      await answerAsTheGuideSays(agent, answer);
      expect(agent.pendingInterrupts).toEqual([]);
      expect(await say('Is it done?')).toBe('noted');
      expect(world.paid).toEqual(['invoice']);
    },
  );

  it('lets a question go when the run finished and only its reply was lost', async () => {
    const { world, agent, say, answer, loseNextReply } = await asked(door, approval);
    loseNextReply();
    await expect(answerAsTheGuideSays(agent, answer)).rejects.toThrow('the connection was lost');
    expect(world.paid).toEqual(['invoice']);
    expect(agent.pendingInterrupts).toHaveLength(1);

    await answerAsTheGuideSays(agent, answer);
    expect(agent.pendingInterrupts).toEqual([]);
    expect(await say('Is it done?')).toBe('noted');
    expect(world.paid).toEqual(['invoice']);
  });

  it('keeps an approval that was answered for another request: the right answer still pays', async () => {
    const { world, agent, codes, answer } = await asked(door, approval);
    const other = { ...(answer.payload as object), requestId: 'f'.repeat(64) };
    await answerAsTheGuideSays(agent, { ...answer, payload: other });
    expect(codes).toEqual([name === 'streamHandler' ? undefined : 'ERR_RESUME_DECISION']);
    expect(world.paid).toEqual([]);
    expect(agent.pendingInterrupts).toHaveLength(1);

    await answerAsTheGuideSays(agent, answer);
    expect(world.paid).toEqual(['invoice']);
    expect(agent.pendingInterrupts).toEqual([]);
  });

  /** Who asks for the sign-in: one agent, or the first of two agents in a flow. `standingAgent` serves an agent only. */
  const signIns: readonly (readonly [string, typeof payer])[] = [
    ['an agent', payer],
    ...(name === 'streamHandler' ? [['a flow', flow] as const] : []),
  ];

  it.each(signIns)(
    'a sign-in of %s answered too early is asked again: nothing runs, and it pays once when it is done',
    async (_who, build) => {
      const { world, agent, codes, say, answer } = await asked(door, signIn, build);
      await answerAsTheGuideSays(agent, answer);
      expect(codes).toEqual([]);
      expect(world.paid).toEqual([]);
      const [again, ...others] = agent.pendingInterrupts;
      expect(others).toEqual([]);
      expect(again!.id).not.toBe(answer.interruptId);

      world.signedIn = true;
      await answerAsTheGuideSays(agent, { ...answer, interruptId: again!.id });
      expect(world.paid).toEqual(['invoice']);
      expect(agent.pendingInterrupts).toEqual([]);
      expect(await say('Is it done?')).toBe('noted');
      expect(world.paid).toEqual(['invoice']);
    },
  );

  it.each(signIns)(
    'a sign-in of %s whose new question was lost on the way is still answered: it pays once',
    async (_who, build) => {
      const { world, agent, codes, say, answer, loseNextReply } = await asked(door, signIn, build);
      // Clicked too early twice, and the page never got the question back.
      for (const _click of [1, 2]) {
        loseNextReply();
        await expect(answerAsTheGuideSays(agent, answer)).rejects.toThrow(
          'the connection was lost',
        );
        expect(agent.pendingInterrupts.map(({ id }) => id)).toEqual([answer.interruptId]);
        expect(world.paid).toEqual([]);
      }

      world.signedIn = true;
      await answerAsTheGuideSays(agent, answer);
      expect(codes).toEqual([]);
      expect(world.paid).toEqual(['invoice']);
      expect(agent.pendingInterrupts).toEqual([]);
      expect(await say('Is it done?')).toBe('noted');
      expect(world.paid).toEqual(['invoice']);
    },
  );

  it.each(signIns)(
    'a sign-in of %s that cannot be checked keeps its question: the same answer pays once later',
    async (_who, build) => {
      const { world, agent, codes, answer } = await asked(door, signIn, build);
      world.signedIn = true;
      world.vaultDown = true;
      await answerAsTheGuideSays(agent, answer);
      // As the guide says: the run failed, and nothing names the reason.
      expect(codes).toEqual([undefined]);
      expect(world.paid).toEqual([]);
      expect(agent.pendingInterrupts.map(({ id }) => id)).toEqual([answer.interruptId]);

      world.vaultDown = false;
      await answerAsTheGuideSays(agent, answer);
      expect(world.paid).toEqual(['invoice']);
      expect(agent.pendingInterrupts).toEqual([]);
    },
  );

  it.each(signIns)(
    'a sign-in of %s answered with a "no" lets the question go, and the person can go on',
    async (who, build) => {
      const { world, agent, codes, say, answer } = await asked(door, signIn, build);
      await answerAsTheGuideSays(agent, { ...answer, payload: { approved: false } });
      expect(codes).toEqual([]);
      expect(agent.pendingInterrupts).toEqual([]);
      // In a flow a person decided that the next step runs without the look-up.
      const paid = who === 'a flow' ? ['invoice'] : [];
      expect(world.paid).toEqual(paid);
      expect(await say('Never mind')).toBe('noted');
      expect(world.paid).toEqual(paid);
    },
  );
});
