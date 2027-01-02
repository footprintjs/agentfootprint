import { flowChart } from 'footprintjs';
import { expect, it } from 'vitest';
import { Agent } from '../../core/Agent.js';
import { mock } from '../../llm-providers.js';
import { defineTool } from '../../tools/tools.js';
import {
  flowchartAsMemory,
  InMemoryStore,
  type MemoryIdentity,
  type MemoryState,
} from '../../doors/memory.js';

const quiet = { thinkingMs: 0, chunkDelayMs: 0 };
const identity = { tenant: 'shop', principal: 'customer', conversationId: 'c1' };

function setup(store?: InMemoryStore, corpus?: MemoryIdentity) {
  const writes: number[] = [];
  let reject = false;
  const read = flowChart<MemoryState>(
    'Look up',
    (scope) => {
      if (corpus) expect(scope.identity).toEqual(corpus);
      scope.formatted = [];
    },
    'read',
  ).build();
  const write = flowChart<MemoryState>(
    'Keep',
    (scope) => {
      if (reject) throw new Error('writer failed');
      if (corpus) expect(scope.identity).toEqual(corpus);
      expect(scope.newMessages.map((m) => m.content)).toEqual(['question', 'answer']);
      expect(scope.messages.some((m) => m.content === 'question')).toBe(true);
      writes.push(scope.turnNumber);
    },
    'write',
  ).build();
  const run = async (who: MemoryIdentity) => {
    const provider = mock({ ...quiet, reply: 'answer' });
    // A new definition and Agent for every question, retaining only the store.
    const agent = Agent.create({ provider, model: 'offline' })
      .memory(flowchartAsMemory({ id: 'notes', name: 'old', read, write, store, corpus }))
      .build();
    try {
      await agent.run({ message: 'question', identity: who });
    } finally {
      await agent.shutdown();
    }
  };
  return {
    writes,
    run,
    rejectWrites(value: boolean) {
      reject = value;
    },
  };
}

it('numbers writes even when the chart keeps its own notes outside the store', async () => {
  const store = new InMemoryStore();
  const { run, writes } = setup(store);
  await run(identity);
  await run(identity);
  await run({ ...identity, conversationId: 'c2' });
  await run({ ...identity, tenant: 'other' });
  await run({ ...identity, principal: 'other' });
  await run(identity);
  expect(writes).toEqual([1, 2, 1, 1, 1, 3]);
  expect((await store.list(identity)).entries).toEqual([]);
});

it('keeps the marker separate from shared corpus data', async () => {
  const store = new InMemoryStore();
  const corpus = { conversationId: 'public' };
  const { run, writes } = setup(store, corpus);
  await run(identity);
  await run({ ...identity, principal: 'other' });
  await run(identity);
  expect(writes).toEqual([1, 1, 2]);
  expect((await store.list(corpus)).entries).toEqual([]);
});

it('does not silently advance a failed write', async () => {
  const { run, writes, rejectWrites } = setup(new InMemoryStore());
  rejectWrites(true);
  await expect(run(identity)).rejects.toThrow('writer failed');
  rejectWrites(false);
  await run(identity);
  expect(writes).toEqual([1]);
});

it('a fresh question without a store or history starts from turn one', async () => {
  const { run, writes } = setup();
  await run(identity);
  await run(identity);
  expect(writes).toEqual([1, 1]);
});

it.each(['classic', 'dynamic', 'dynamic-grouped', 'dynamic-whole-pass'] as const)(
  'refreshes only every-iteration memory in %s and clears the old note',
  async (reactMode) => {
    const requests: string[] = [];
    const provider = mock({
      ...quiet,
      respond(req) {
        requests.push(JSON.stringify(req));
        return requests.length === 1
          ? { toolCalls: [{ id: 'call', name: 'lookup', args: {} }] }
          : 'done';
      },
    });
    const roles: string[] = [];
    let regular = 0;
    const read = flowChart<MemoryState>(
      'Check progress',
      (scope) => {
        const role = scope.messages.at(-1)!.role;
        roles.push(role);
        scope.formatted = role === 'tool' ? [] : [{ role: 'system', content: 'temporary note' }];
      },
      'progress',
    ).build();
    const once = flowChart<MemoryState>(
      'Read once',
      (scope) => {
        ++regular;
        scope.formatted = [{ role: 'system', content: 'stable note' }];
      },
      'read',
    ).build();
    const agent = Agent.create({ provider, model: 'offline', reactMode })
      .memory(flowchartAsMemory({ id: 'stable', name: 'once', read: once }))
      .memory(flowchartAsMemory({ id: 'notes', name: 'repeat', timing: 'every-iteration', read }))
      .tool(
        defineTool({
          name: 'lookup',
          description: 'Look it up',
          inputSchema: { type: 'object', properties: {} },
          execute: () => 'found',
        }),
      )
      .build();
    try {
      expect(await agent.run({ message: 'find it' })).toBe('done');
      expect(regular).toBe(1);
      expect(roles).toEqual(['user', 'tool']);
      expect(requests[0]).toContain('temporary note');
      expect(requests[1]).not.toContain('temporary note');
      expect(requests[1]).toContain('stable note');
      expect(agent.getSnapshot()?.sharedState).toMatchObject({ memoryHandoverCount_notes: 0 });
    } finally {
      await agent.shutdown();
    }
  },
);
