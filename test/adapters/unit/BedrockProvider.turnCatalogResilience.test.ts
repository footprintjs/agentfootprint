import { describe, expect, it, vi } from 'vitest';
import { Agent, receiptAt } from '../../../src/index.js';
import { recordRun } from '../../../src/doors/observe.js';
import { withTurnCatalogCompletionPolicy } from '../../../src/doors/providers.js';
import { withCircuitBreaker, withFallback, withRetry } from '../../../src/doors/resilience.js';
import type { LLMProvider } from '../../../src/provider-contract/types.js';
import { fixture, identity, model } from './BedrockProvider.turnCatalog.fixture.js';

const profile = 'us.' + model;
const request = { message: 'Read a local sample', identity };
const fast = { initialDelayMs: 0, maxAttempts: 2 };

function build(f: ReturnType<typeof fixture>, provider: LLMProvider, model = profile) {
  return Agent.create({ provider, model, turnResourceCatalog: f.port }).build();
}

function hostPolicy(provider: LLMProvider, signal?: AbortSignal) {
  const prepare = vi.fn(() => ({ maxRequestBytes: 32_000, signal }));
  const afterComplete = vi.fn();
  return {
    prepare,
    afterComplete,
    provider: withTurnCatalogCompletionPolicy(provider, { prepare, afterComplete }),
  };
}

describe('turn resource catalog through the public resilience wrappers', () => {
  it('runs the real retry route with a complete-only host guard and one captured catalog', async () => {
    const f = fixture(undefined, 'done', false, undefined, ['error', 'done']);
    const policy = hostPolicy(f.provider);
    const onRetry = vi.fn();
    const a = build(f, withRetry(policy.provider, { ...fast, onRetry }));
    await expect(a.run(request)).resolves.toBe('done');
    expect(f.port.capture).toHaveBeenCalledTimes(1);
    expect(policy.prepare).toHaveBeenCalledTimes(1);
    expect(policy.afterComplete).toHaveBeenCalledExactlyOnceWith({
      content: 'done',
      toolCalls: [],
    });
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(f.commands.map((c) => c.name)).toEqual(['Converse', 'Converse']);
    for (const { body } of f.commands) {
      expect(body.modelId).toBe(profile);
      expect(body.messages.filter((m) => JSON.stringify(m).includes('East'))).toHaveLength(1);
    }
  });

  it.each(['us', 'global'])(
    'preserves the resolved %s profile, marker and catalog through the consumer retry order',
    async (region) => {
      const modelId = region + '.anthropic.claude-opus-4-8';
      const f = fixture(undefined, 'done', false, undefined, ['error', 'done']);
      const other = fixture();
      const policy = hostPolicy(f.provider);
      const onRetry = vi.fn();
      const retrying = withRetry(policy.provider, { ...fast, onRetry });
      const prefix = 'Read the supplied data before drawing a conclusion. '.repeat(180);
      const agent = Agent.create({
        provider: retrying,
        model: modelId,
        turnResourceCatalog: f.port,
      })
        .system(prefix, { cache: 'always' })
        .build();
      const recording = recordRun(agent);
      try {
        await expect(agent.run(request)).resolves.toBe('done');
        expect(f.port.capture).toHaveBeenCalledTimes(1);
        expect(onRetry).toHaveBeenCalledTimes(1);
        expect(policy.afterComplete).toHaveBeenCalledExactlyOnceWith({
          content: 'done',
          toolCalls: [],
        });
        expect(f.commands.map(({ name }) => name)).toEqual(['Converse', 'Converse']);
        for (const { body } of f.commands) {
          expect(body.modelId).toBe(modelId);
          expect(body.system).toEqual([{ text: prefix }, { cachePoint: { type: 'default' } }]);
          expect(
            body.messages.filter((message) => JSON.stringify(message).includes('East')),
          ).toHaveLength(1);
        }
        expect(f.commands[0]?.body).toEqual(f.commands[1]?.body);
        const snapshot = JSON.parse(JSON.stringify(recording.toRecording().snapshot));
        expect(receiptAt(snapshot, 1)?.cache).toMatchObject({
          strategy: 'breakpoints',
          strategySource: 'provider',
        });
        expect(() => build(f, withFallback(retrying, other.provider), modelId)).toThrow(
          /qualified/,
        );
        expect(f.commands).toHaveLength(2);
        expect(other.commands).toHaveLength(0);
        expect(f.port.capture).toHaveBeenCalledTimes(1);
      } finally {
        recording.stop();
        await agent.shutdown();
      }
    },
  );

  it('allows native stream use with one actual stream entry and its native completion fallback', async () => {
    const f = fixture();
    await expect(build(f, withRetry(f.provider, fast)).run(request)).resolves.toBe('done');
    expect(f.commands.map((c) => c.name)).toEqual(['ConverseStream', 'Converse']);
    expect(f.commands.every((c) => JSON.stringify(c.body.messages.at(-1)).includes('East'))).toBe(
      true,
    );
  });

  it.each(['revoke', 'cancel', 'replace'] as const)(
    'allows no second send when the retry callback will %s',
    async (action) => {
      const f = fixture(undefined, 'done', false, undefined, ['error', 'done']);
      const ctrl = new AbortController();
      const policy = hostPolicy(f.provider, ctrl.signal);
      const injectedGetter = vi.fn(() => f.provider.stream);
      const onRetry = vi.fn(() => {
        if (action === 'revoke') f.revoke();
        if (action === 'cancel') ctrl.abort();
        if (action === 'replace')
          Object.defineProperty(f.provider, 'complete', { get: injectedGetter });
      });
      const a = build(
        f,
        withRetry(policy.provider, { ...fast, maxAttempts: 4, onRetry, shouldRetry: () => true }),
      );
      await expect(a.run(request)).rejects.toThrow(/withheld|abort|binding changed/i);
      expect(f.commands).toHaveLength(1);
      expect(injectedGetter).not.toHaveBeenCalled();
      expect(onRetry).toHaveBeenCalledTimes(1);
      expect(policy.afterComplete).not.toHaveBeenCalled();
    },
  );

  it('rechecks permission at the SDK send after retry command preparation', async () => {
    let constructed = 0;
    const f = fixture(
      undefined,
      'done',
      false,
      () => {
        if (++constructed === 2) f.revoke();
      },
      ['error', 'done'],
    );
    const policy = hostPolicy(f.provider);
    const a = build(f, withRetry(policy.provider, fast));
    await expect(a.run(request)).rejects.toThrow(/withheld/);
    expect(constructed).toBe(2);
    expect(f.commands).toHaveLength(1);
    expect(policy.afterComplete).not.toHaveBeenCalled();
  });

  it('keeps a run-configured model eligible and refuses an unsupported runtime selection', async () => {
    const f = fixture();
    const a = Agent.create({
      provider: withRetry(f.provider, fast),
      model: 'unsupported-default',
      turnResourceCatalog: f.port,
    })
      .configure(({ message }) => ({
        model: message === request.message ? profile : 'unsupported',
      }))
      .build();
    await expect(a.run(request)).resolves.toBe('done');
    expect(f.commands).toHaveLength(2);
    await expect(a.run({ ...request, message: 'unsupported' })).rejects.toThrow(/qualified/);
    expect(f.commands).toHaveLength(2);
  });

  it('treats refusal of a returned reply as terminal even with a host retry predicate', async () => {
    const f = fixture();
    const policy = hostPolicy(f.provider);
    policy.afterComplete.mockImplementation(() => {
      throw new Error('empty reply refused');
    });
    const shouldRetry = vi.fn(() => true);
    await expect(
      build(f, withRetry(policy.provider, { ...fast, shouldRetry })).run(request),
    ).rejects.toThrow(/empty reply refused/);
    expect(f.commands).toHaveLength(1);
    expect(shouldRetry).not.toHaveBeenCalled();
  });

  it('stops waiting for a stalled reply guard when the host cancels', async () => {
    const f = fixture();
    const ctrl = new AbortController();
    const policy = hostPolicy(f.provider, ctrl.signal);
    policy.afterComplete.mockImplementation(() => {
      ctrl.abort();
      return new Promise<void>(() => {});
    });
    const shouldRetry = vi.fn(() => true);
    await expect(
      build(f, withRetry(policy.provider, { ...fast, shouldRetry })).run(request),
    ).rejects.toThrow(/abort/i);
    expect(f.commands).toHaveLength(1);
    expect(shouldRetry).not.toHaveBeenCalled();
  });

  it('keeps ordinary unarmed retry behavior', async () => {
    const f = fixture(undefined, 'done', false, undefined, ['error', 'done']);
    const a = Agent.create({ provider: withRetry(f.provider, fast), model: profile }).build();
    await expect(a.run(request)).resolves.toBe('done');
    expect(f.commands.map((c) => c.name)).toEqual([
      'ConverseStream',
      'Converse',
      'ConverseStream',
      'Converse',
    ]);
    expect(f.port.capture).not.toHaveBeenCalled();
    expect(JSON.stringify(f.commands)).not.toContain('East');
  });

  it('can fall back through a separately qualified wrapper around the same native recipient', async () => {
    const f = fixture(undefined, 'done', false, undefined, ['error', 'done']);
    const policy = hostPolicy(f.provider);
    const provider = withFallback(
      withRetry(policy.provider, { maxAttempts: 1 }),
      withCircuitBreaker(policy.provider),
    );
    await expect(build(f, provider).run(request)).resolves.toBe('done');
    expect(f.commands.map((c) => c.name)).toEqual(['Converse', 'Converse']);
    expect(policy.prepare).toHaveBeenCalledTimes(1);
    expect(policy.afterComplete).toHaveBeenCalledTimes(1);
  });

  it('checks permission after the fallback callback', async () => {
    const f = fixture(undefined, 'done', false, undefined, ['error', 'done']);
    const policy = hostPolicy(f.provider);
    const provider = withFallback(policy.provider, withRetry(policy.provider, fast), {
      onFallback: f.revoke,
    });
    await expect(build(f, provider).run(request)).rejects.toThrow(/withheld/);
    expect(f.commands).toHaveLength(1);
    expect(policy.afterComplete).not.toHaveBeenCalled();
  });

  it('refuses statically unsupported models, unknown fallback arms and distinct recipients at build', () => {
    const f = fixture();
    const other = fixture();
    const unknown = { name: f.provider.name, complete: vi.fn() };
    expect(() => build(f, withRetry(f.provider), 'unsupported-model')).toThrow(/qualified/);
    expect(() => build(f, withFallback(f.provider, unknown))).toThrow(/qualified/);
    expect(() => build(f, withFallback(f.provider, other.provider))).toThrow(/qualified/);
    expect(unknown.complete).not.toHaveBeenCalled();
    expect(f.port.capture).not.toHaveBeenCalled();
    expect(f.commands).toHaveLength(0);
    expect(other.commands).toHaveLength(0);
  });

  it('checks permission after the half-open callback without counting the refusal as a new failure', async () => {
    const f = fixture(undefined, 'done', false, undefined, ['error', 'done']);
    const policy = hostPolicy(f.provider);
    const transitions: string[] = [];
    const provider = withCircuitBreaker(policy.provider, {
      failureThreshold: 1,
      cooldownMs: 0,
      onStateChange(state) {
        transitions.push(state);
        if (state === 'half-open') f.revoke();
      },
    });
    const a = build(f, provider);
    await expect(a.run(request)).rejects.toThrow(/scripted interruption/);
    await expect(a.run(request)).rejects.toThrow(/withheld/);
    expect(f.commands).toHaveLength(1);
    expect(transitions).toEqual(['open', 'half-open']);
  });
});
