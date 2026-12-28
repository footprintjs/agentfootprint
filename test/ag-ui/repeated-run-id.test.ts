/**
 * A page names its runs itself, and may name two of them the same. What it can be asked is still told apart: every
 * question and every tool call the page runs has an id of its own, so an answer to an earlier one is refused by name.
 *
 * Each case drives the served route the way a page does, over HTTP bodies. The same page with a new run id per request
 * is the baseline: both must behave alike.
 */
import { describe, expect, it } from 'vitest';
import { Agent, defineTool } from '../../src/index.js';
import { agUi } from '../../src/ag-ui/adapter.js';
import { memorySessions } from '../../src/hosting/memorySessions.js';
import { streamHandler } from '../../src/hosting/streamHandler.js';
import type { ThreadBinder } from '../../src/hosting/protocolAdapter.js';

type Wire = Record<string, unknown> & { type: string };
interface Reply {
  readonly status: number;
  readonly code?: string;
  readonly events: readonly Wire[];
}

const onePerson: ThreadBinder = { bind: ({ conversation }) => ({ sessionId: conversation }) };

/** A model that proposes `calls` one after another, then ends. */
const proposes = (calls: readonly { name: string; args: Record<string, unknown> }[]) => ({
  name: 'scripted',
  complete: async ({ messages }: { messages: readonly { role: string }[] }) => {
    const done = messages.filter((message) => message.role === 'tool').length;
    const next = calls[done];
    return {
      content: next === undefined ? 'Over.' : '',
      toolCalls: next === undefined ? [] : [{ id: `call-${done}`, ...next }],
      usage: { input: 1, output: 1 },
      stopReason: next === undefined ? ('stop' as const) : ('tool_use' as const),
    };
  },
});

/** One page on one conversation, naming its runs by `runIds`. */
function page(agent: Parameters<typeof streamHandler>[0]['agent'], runIds: () => string) {
  const handle = streamHandler({
    agent,
    adapter: agUi({
      frontendTools: {
        confirm: {
          description: 'Ask the person in the page.',
          inputSchema: { type: 'object', properties: { what: { type: 'string' } } },
        },
      },
    }),
    threads: onePerson,
    sessions: memorySessions(),
    heartbeatMs: 0,
  });
  return async (extra: Record<string, unknown>): Promise<Reply> => {
    const response = await handle(
      new Request('http://localhost/ag-ui', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          threadId: 'chat',
          runId: runIds(),
          messages: [{ id: 'u1', role: 'user', content: 'Pay both.' }],
          tools: [],
          context: [],
          ...extra,
        }),
      }),
    );
    const text = await response.text();
    const events = text
      .split('\n\n')
      .filter((frame) => frame.startsWith('data: '))
      .map((frame) => JSON.parse(frame.slice('data: '.length)) as Wire);
    const code = /"code":"([^"]+)"/.exec(text)?.[1];
    return { status: response.status, events, ...(code !== undefined && { code }) };
  };
}

const RUN_IDS: readonly (readonly [string, () => () => string])[] = [
  ['the same run id every time', () => () => 'run'],
  [
    'a new run id every time',
    () => {
      let n = 0;
      return () => `run-${n++}`;
    },
  ],
];

const interruptOf = (reply: Reply): string => {
  const outcome = reply.events.at(-1)?.outcome as { interrupts?: { id: string }[] } | undefined;
  return outcome?.interrupts?.[0]?.id ?? 'no question';
};
const pendingCallOf = (reply: Reply): string => {
  const outcome = reply.events.at(-1)?.outcome as { pendingToolCallIds?: string[] } | undefined;
  return outcome?.pendingToolCallIds?.[0] ?? 'no call';
};

describe.each(RUN_IDS)('a page that sends %s', (_, runIds) => {
  it('an old approval sent again does not approve the next payment', async () => {
    const paid: string[] = [];
    const pay = defineTool({
      name: 'pay',
      description: 'Pay someone.',
      checkIn: 'always',
      inputSchema: {
        type: 'object',
        properties: { to: { type: 'string' }, amount: { type: 'number' } },
      },
      execute: async (args: { to?: string; amount?: number }) => {
        paid.push(`${args.to} ${args.amount}`);
        return 'paid';
      },
    });
    const post = page(
      () =>
        Agent.create({
          provider: proposes([
            { name: 'pay', args: { to: 'Ana', amount: 10 } },
            { name: 'pay', args: { to: 'Bob', amount: 9999 } },
          ]),
          model: 'm',
        })
          .system('s')
          .tool(pay)
          .build(),
      runIds(),
    );
    const yesTo = (interruptId: string) => ({
      resume: [{ interruptId, status: 'resolved', payload: { approved: true, by: 'manager' } }],
    });

    const first = await post({});
    const aboutAna = yesTo(interruptOf(first));
    const second = await post(aboutAna);
    expect(paid).toEqual(['Ana 10']);
    expect(interruptOf(second)).not.toBe(interruptOf(first));

    const again = await post(aboutAna);
    expect([again.status, again.code]).toEqual([400, 'ERR_UNKNOWN_INTERRUPT']);
    expect(paid).toEqual(['Ana 10']);

    // The question that waits still takes its own answer.
    await post(yesTo(interruptOf(second)));
    expect(paid).toEqual(['Ana 10', 'Bob 9999']);
  });

  it('an old result of a tool the page runs does not answer a call of a later message', async () => {
    const results: string[] = [];
    // One call per message of the person: "confirm", then the end once its result is in.
    const provider = {
      name: 'scripted',
      complete: async ({
        messages,
      }: {
        messages: readonly { role: string; content?: unknown }[];
      }) => {
        const last = messages.at(-1);
        const answered = last?.role === 'tool';
        if (answered) results.push(String(last.content));
        return {
          content: answered ? 'Over.' : '',
          toolCalls: answered
            ? []
            : [{ id: 'call', name: 'confirm', args: { what: 'the payment' } }],
          usage: { input: 1, output: 1 },
          stopReason: answered ? ('stop' as const) : ('tool_use' as const),
        };
      },
    };
    const post = page(
      ({ tools }) =>
        Agent.create({ provider, model: 'm' })
          .system('s')
          .tools([...tools])
          .build(),
      runIds(),
    );
    const says = (...messages: unknown[]) => ({
      messages,
      tools: [{ name: 'confirm', description: 'page words', parameters: {} }],
    });
    const result = (toolCallId: string, content: string) => ({
      id: 't',
      role: 'tool',
      toolCallId,
      content,
    });

    const first = await post(says({ id: 'u1', role: 'user', content: 'Pay Ana 10.' }));
    const aboutAna = says(result(pendingCallOf(first), 'yes'));
    await post(aboutAna);
    expect(results).toEqual(['yes']);

    const second = await post(says({ id: 'u2', role: 'user', content: 'Pay Bob 9999.' }));
    expect(pendingCallOf(second)).not.toBe(pendingCallOf(first));
    const again = await post(aboutAna);
    expect([again.status, again.code]).toEqual([400, 'ERR_UNKNOWN_TOOL_CALL']);
    expect(results).toEqual(['yes']);

    await post(says(result(pendingCallOf(second), 'no')));
    expect(results).toEqual(['yes', 'no']);
  });
});
