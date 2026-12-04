import { expect, it } from 'vitest';
import { Agent, defineTool } from '../src/index.js';
import { mock } from '../src/providers.js';
import { withInitialArgumentConstraint } from '../src/doors/security.js';

it.each(['list', 'membership'] as const)(
  'checks cancellation before inspecting a %s answer',
  async (mode) => {
    async function run(cancel: boolean) {
      const controller = new AbortController();
      const counts = { reads: 0, inspections: 0, acknowledgements: 0, entries: 0 };
      const raw = defineTool({
        name: 'choose',
        description: 'Choose one value.',
        inputSchema: { type: 'object', properties: { value: { type: 'string' } } },
        execute() {
          counts.entries++;
          return 'entered';
        },
      });
      function settle<T extends object>(value: T) {
        counts.reads++;
        // Resolve the source and cancel before the awaiting continuation inspects the reply.
        if (cancel)
          queueMicrotask(() => queueMicrotask(() => controller.abort(new Error('stopped'))));
        return Promise.resolve(
          new Proxy(value, {
            getPrototypeOf(target) {
              counts.inspections++;
              return Reflect.getPrototypeOf(target);
            },
          }),
        );
      }
      const options = {
        sourceId: 'available',
        argument: 'value',
        admit(_row: unknown, digest: string) {
          counts.acknowledgements++;
          return digest;
        },
      };
      const enrolled =
        mode === 'list'
          ? withInitialArgumentConstraint(raw, {
              ...options,
              read: () => settle({ revision: 'r1', allowed: ['ready'] }),
            })
          : withInitialArgumentConstraint(raw, {
              ...options,
              membership: () => settle({ revision: 'r1', member: true }),
            });
      const agent = Agent.create({
        model: 'mock',
        provider: mock({
          replies: [{ toolCalls: [{ id: 'a', name: 'choose', args: { value: 'ready' } }] }, 'done'],
        }),
      })
        .tool(enrolled)
        .build();
      try {
        const running = agent.run(
          { message: 'Choose.', identity: { conversationId: 'local' } },
          { signal: controller.signal },
        );
        if (cancel) await expect(running).rejects.toThrow();
        else await running;
      } finally {
        await agent.shutdown();
      }
      return counts;
    }
    expect(await run(false)).toEqual({ reads: 1, inspections: 1, acknowledgements: 1, entries: 1 });
    expect(await run(true)).toEqual({ reads: 1, inspections: 0, acknowledgements: 0, entries: 0 });
  },
);
