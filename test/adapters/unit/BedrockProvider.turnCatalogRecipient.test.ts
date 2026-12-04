import { expect, it, vi } from 'vitest';
import { Agent } from '../../../src/index.js';
import { withTurnCatalogCompletionPolicy } from '../../../src/doors/providers.js';
import { withRetry } from '../../../src/doors/resilience.js';
import { fixture, identity } from './BedrockProvider.turnCatalog.fixture.js';

const model = 'us.anthropic.claude-opus-4-8';

it.each(['unchanged', 'replacement', 'proxy prototype', 'accessor'] as const)(
  'qualifies the exact sender at the final catalog grant (%s)',
  async (change) => {
    let constructions = 0;
    let retryGrants = 0;
    const f = fixture(undefined, 'done', false, () => constructions++, ['error', 'done']);
    const original = f.client.send;
    const alternate = vi.fn(async () => {
      throw new Error('Unexpected SDK send');
    });
    const inherited = Object.create(Object.getPrototypeOf(f.client), {
      send: { value: original, writable: true, configurable: true },
    });
    Reflect.deleteProperty(f.client, 'send');
    Object.setPrototypeOf(f.client, inherited);
    const trap = vi.fn(() => f.revoke());
    const getter = vi.fn(() => original);
    f.port.canServe = () => {
      // The second grant after retry command construction is the final one.
      if (constructions === 2 && ++retryGrants === 2) {
        if (change === 'replacement') f.client.send = alternate;
        if (change === 'proxy prototype') {
          Object.setPrototypeOf(
            f.client,
            new Proxy(inherited, {
              getOwnPropertyDescriptor(target, key) {
                trap();
                return Reflect.getOwnPropertyDescriptor(target, key);
              },
            }),
          );
        }
        if (change === 'accessor') Object.defineProperty(f.client, 'send', { get: getter });
      }
      return true;
    };
    const guarded = withTurnCatalogCompletionPolicy(f.provider, {
      prepare: () => ({ maxRequestBytes: 32_000 }),
    });
    const agent = Agent.create({
      model,
      provider: withRetry(guarded, { initialDelayMs: 0, maxAttempts: 2 }),
      turnResourceCatalog: f.port,
    }).build();
    try {
      const result = await agent.run({ message: 'Read the local fixture.', identity }).then(
        (value) => ({ resolved: value }),
        (error: unknown) => ({ rejected: error instanceof Error ? error.message : String(error) }),
      );
      expect(retryGrants).toBe(2);
      expect({ result, nativeSends: f.commands.map(({ name }) => name) }).toEqual(
        change === 'unchanged'
          ? { result: { resolved: 'done' }, nativeSends: ['Converse', 'Converse'] }
          : {
              result: { rejected: expect.stringContaining('SDK recipient changed') },
              nativeSends: ['Converse'],
            },
      );
      expect(alternate).not.toHaveBeenCalled();
      expect(trap).not.toHaveBeenCalled();
      expect(getter).not.toHaveBeenCalled();
    } finally {
      await agent.shutdown();
    }
  },
);

it('keeps ordinary Bedrock dispatch on the current SDK method and receiver', async () => {
  const f = fixture();
  const ordinary = vi.fn(f.client.send);
  Object.defineProperty(f.client, 'send', { get: () => ordinary });
  const agent = f.agent(false);
  try {
    expect(await agent.run({ message: 'Read the local fixture.', identity })).toBe('done');
    expect(ordinary).toHaveBeenCalledTimes(2);
    expect(ordinary.mock.contexts).toEqual([f.client, f.client]);
    expect(f.port.capture).not.toHaveBeenCalled();
  } finally {
    await agent.shutdown();
  }
});
