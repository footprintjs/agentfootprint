import { expect, it, vi } from 'vitest';
import { Agent, defineTool, inMemoryArtifacts } from '../../src/index.js';
import { mock } from '../../src/llm-providers.js';

const scope = { conversationId: 'no-observer-review' };

it.each([
  { at: 'get', retired: false, lists: 1 },
  { at: 'get', retired: true, lists: 0 },
  { at: 'list', retired: false, lists: 1 },
  { at: 'list', retired: true, lists: 1 },
])(
  'requires current permission for pointer advice without an observer ($at, retired=$retired)',
  async ({ at, retired, lists }) => {
    const owner = inMemoryArtifacts();
    const seed = await owner.put(scope, {
      kind: 'sample',
      mediaType: 'text/plain',
      data: 'inert ordinary sample',
    });
    const pointer = await inMemoryArtifacts().put(scope, {
      kind: 'sample',
      mediaType: 'text/plain',
      data: 'inert absent sample',
      pointer: { version: 1, resourceId: 'absent-sample' },
    });
    expect(pointer.meta.ref).toMatch(/^art_p1_/);
    const enteredRead = Promise.withResolvers<void>();
    const finishRead = Promise.withResolvers<void>();
    let current = true;
    const store = {
      ...owner,
      get: vi.fn(async (...args: Parameters<typeof owner.get>) => {
        const found = await owner.get(...args);
        if (at === 'get') {
          enteredRead.resolve();
          await finishRead.promise;
        }
        return found;
      }),
      list: vi.fn(async (...args: Parameters<typeof owner.list>) => {
        const page = await owner.list(...args);
        if (at === 'list') {
          enteredRead.resolve();
          await finishRead.promise;
        }
        return page;
      }),
    };
    const serve: string[] = [];
    const execute = vi.fn(() => 'read');
    const agent = Agent.create({
      model: 'test',
      provider: mock({
        respond(request) {
          const results = request.messages.filter((message) => message.role === 'tool');
          if (results.length) {
            for (const result of results)
              if (typeof result.content === 'string') serve.push(result.content);
            return 'done';
          }
          return {
            toolCalls: [
              { id: 'fixture-call', name: 'read_item', args: { item: pointer.meta.ref } },
            ],
          };
        },
      }),
      permissionChecker: {
        name: 'fixture-permission',
        check: () => ({ result: current ? 'allow' : 'deny' }),
      },
      artifacts: { store },
    })
      .tool(
        defineTool({
          name: 'read_item',
          description: 'Read an inert sample.',
          inputSchema: { type: 'object', properties: { item: { type: 'string' } } },
          wants: { item: 'sample' },
          execute,
        }),
      )
      .build();

    try {
      const run = agent.run({ message: 'Read the sample.', identity: scope });
      await Promise.race([
        enteredRead.promise,
        run.then(() => {
          throw new Error(`Expected pending ${at}`);
        }),
      ]);
      current = !retired;
      finishRead.resolve();
      await run;
      expect(store.get).toHaveBeenCalledTimes(1);
      expect(execute).not.toHaveBeenCalled();
      expect({
        lists: store.list.mock.calls.length,
        disclosed: serve.some((message) => message.includes(seed.meta.ref)),
      }).toEqual({ lists, disclosed: !retired });
    } finally {
      finishRead.resolve();
      await agent.shutdown();
    }
  },
);
