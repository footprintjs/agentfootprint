import { expect, it, vi } from 'vitest';
import { Agent, allow, defineTool, inMemoryArtifacts } from '../../src/index.js';
import { mock } from '../../src/llm-providers.js';

const scope = { conversationId: 'observation-test' };
const cases = [
  { name: 'current', observed: 1, entered: 1 },
  { name: 'stale', observed: 1, entered: 0 },
  { name: 'retired while returning stale', observed: 1, entered: 0 },
  { name: 'initial denial', observed: 0, entered: 0 },
  { name: 'retired during get', observed: 0, entered: 0 },
  { name: 'retired during suggestion list', observed: 0, entered: 0 },
  { name: 'retired during observation', observed: 1, entered: 0 },
  { name: 'ordinary value', observed: 0, entered: 1 },
] as const;

it.each(cases)(
  'checks authority when observing a pointer: $name',
  async ({ name, observed, entered }) => {
    const owner = inMemoryArtifacts();
    const { meta } = await owner.put(scope, {
      kind: 'sample',
      mediaType: 'text/plain',
      data: 'fixture',
      ...(name !== 'ordinary value' && { pointer: { version: 1 as const, resourceId: 'sample' } }),
    });
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const delayedRead = name === 'retired during get';
    const delayedList = name === 'retired during suggestion list';
    let allowed = name !== 'initial denial';
    const store = {
      ...owner,
      get: vi.fn(async (...args: Parameters<typeof owner.get>) => {
        const record = await owner.get(...args);
        if (delayedRead) {
          started.resolve();
          await release.promise;
        }
        return record;
      }),
      list: vi.fn(async (...args: Parameters<typeof owner.list>) => {
        const page = await owner.list(...args);
        if (delayedList) {
          started.resolve();
          await release.promise;
        }
        return page;
      }),
    };
    const pointerLiveness = vi.fn(() => {
      if (name === 'retired during observation' || name === 'retired while returning stale')
        allowed = false;
      return name === 'stale' || name === 'retired while returning stale'
        ? { state: 'stale' as const }
        : { state: 'live' as const, resourceId: 'sample' };
    });
    const execute = vi.fn(() => 'read');
    const tool = defineTool({
      name: 'read_item',
      description: 'Read the sample.',
      inputSchema: { type: 'object', properties: { item: { type: 'string' } } },
      wants: { item: 'sample' },
      execute,
    });
    const agent = Agent.create({
      model: 'test',
      provider: mock({
        replies: [
          {
            toolCalls: [
              { id: 'c', name: 'read_item', args: { item: delayedList ? 'missing' : meta.ref } },
            ],
          },
          { content: 'done' },
        ],
      }),
      permissionChecker: { name: 'current', check: () => ({ result: allowed ? 'allow' : 'deny' }) },
      artifacts: { store, pointerLiveness },
    })
      .tool(tool)
      .build();
    const refusals: string[] = [];
    agent.on('agentfootprint.artifacts.refused', (event) => refusals.push(event.payload.reason));
    try {
      const run = agent.run({ message: 'Read it.', identity: scope });
      if (delayedRead || delayedList) {
        await Promise.race([
          started.promise,
          run.then(() => {
            throw Error('Expected the paused store operation');
          }),
        ]);
        allowed = false;
        release.resolve();
      }
      await run;
      expect(pointerLiveness).toHaveBeenCalledTimes(observed);
      expect(execute).toHaveBeenCalledTimes(entered);
      expect(store.get).toHaveBeenCalledTimes(name === 'initial denial' ? 0 : 1);
      if (delayedList) expect(store.list).toHaveBeenCalledTimes(1);
      if (delayedRead || name === 'retired while returning stale')
        expect(store.list).not.toHaveBeenCalled();
      if (name === 'stale') expect(store.list).toHaveBeenCalledTimes(1);
      if (entered)
        expect(execute.mock.calls[0]).toEqual([
          expect.objectContaining({ item: 'fixture' }),
          expect.anything(),
        ]);
      if (name === 'stale') expect(refusals).toContain('pointer-stale');
    } finally {
      release.resolve();
      await agent.shutdown();
    }
  },
);

it.each(['allow', 'tool_call', 'user_data'] as const)(
  'checks the effective reference for tool and capability permission (%s)',
  async (decision) => {
    const store = inMemoryArtifacts();
    const put = (value: string) =>
      store.put(scope, {
        kind: 'sample',
        mediaType: 'text/plain',
        data: value,
        pointer: { version: 1, resourceId: value },
      });
    const first = (await put('first')).meta.ref;
    const effective = (await put('second')).meta.ref;
    const checked: { capability: string; item: unknown }[] = [];
    const observed: string[] = [];
    const execute = vi.fn(() => 'served');
    const agent = Agent.create({
      model: 'test',
      provider: mock({
        replies: [
          { toolCalls: [{ id: 'c', name: 'read_item', args: { item: first } }] },
          { content: 'done' },
        ],
      }),
      permissionChecker: {
        name: 'fixture',
        governs: ['user_data'],
        check({ capability, context }) {
          checked.push({ capability, item: context?.item });
          return {
            result: context?.item === effective && decision === capability ? 'deny' : 'allow',
          };
        },
      },
      artifacts: {
        store,
        pointerLiveness({ ref, pointer }) {
          observed.push(ref);
          return { state: 'live', resourceId: pointer.resourceId };
        },
      },
    })
      .tool(
        defineTool({
          name: 'read_item',
          description: 'Read an item.',
          inputSchema: { type: 'object', properties: { item: { type: 'string' } } },
          capabilities: ['user_data'],
          wants: { item: 'sample' },
          execute,
        }),
      )
      .toolMiddleware({
        name: 'choose-second',
        onToolCall: () => allow({ item: effective }, 'selected'),
      })
      .build();
    try {
      await agent.run({ message: 'Read it.', identity: scope });
      expect(checked.slice(0, 2)).toEqual([
        { capability: 'tool_call', item: first },
        { capability: 'user_data', item: first },
      ]);
      const rechecks = checked.slice(2);
      expect(rechecks[0]).toEqual({ capability: 'tool_call', item: effective });
      expect(rechecks.every(({ item }) => item === effective)).toBe(true);
      if (decision !== 'tool_call')
        expect(rechecks).toContainEqual({ capability: 'user_data', item: effective });
      expect(observed).toEqual(decision === 'allow' ? [effective] : []);
      expect(execute).toHaveBeenCalledTimes(decision === 'allow' ? 1 : 0);
      if (decision === 'allow')
        expect(execute).toHaveBeenCalledWith(
          expect.objectContaining({ item: 'second' }),
          expect.anything(),
        );
    } finally {
      await agent.shutdown();
    }
  },
);
