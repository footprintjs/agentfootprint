import { describe, expect, it, vi } from 'vitest';
import {
  Agent,
  ask,
  checkInApproved,
  defineTool,
  inMemoryArtifacts,
  isAskPause,
  type AgentArtifactsOptions,
  type AgentfootprintEventMap,
  type ArtifactStore,
} from '../../src/index.js';
import { mock } from '../../src/llm-providers.js';
import type { LLMRequest, LLMResponse } from '../../src/provider-contract/types.js';
import { pausedRequest } from '../helpers/pausedRequest.js';

const scope = { conversationId: 'closed-tools' };
const finish = { content: 'done', stopReason: 'stop' } as const;
const call = (name: string, args: Record<string, unknown> = {}): Partial<LLMResponse> => ({
  content: '',
  toolCalls: [{ id: 'call-1', name, args }],
  stopReason: 'tool_use',
});
const approval = {
  name: 'approve-presentation',
  onToolCall: () => ask({ question: 'Let this tool run?' }),
};
const hostPresent = defineTool({
  name: 'present',
  description: 'An application tool served by a provider.',
  execute: () => 'host result',
});

function scripted(...replies: Partial<LLMResponse>[]) {
  const inner = mock({ replies });
  const requests: LLMRequest[] = [];
  return {
    requests,
    provider: {
      name: inner.name,
      complete: async (request: LLMRequest) => {
        requests.push(request);
        return inner.complete(request);
      },
    },
  };
}

function observe(agent: Agent) {
  const manifests: AgentfootprintEventMap['agentfootprint.agent.run_configured']['payload'][] = [];
  const minted: AgentfootprintEventMap['agentfootprint.artifacts.minted']['payload'][] = [];
  const presented: AgentfootprintEventMap['agentfootprint.artifacts.presented']['payload'][] = [];
  const results: AgentfootprintEventMap['agentfootprint.stream.tool_end']['payload'][] = [];
  agent.on('agentfootprint.agent.run_configured', (event) => manifests.push(event.payload));
  agent.on('agentfootprint.artifacts.minted', (event) => minted.push(event.payload));
  agent.on('agentfootprint.artifacts.presented', (event) => presented.push(event.payload));
  agent.on('agentfootprint.stream.tool_end', (event) => results.push(event.payload));
  return { manifests, minted, presented, results };
}

const storedValue = { kind: 'dataset/rows', mediaType: 'application/json', data: [1, 2] };
const closedTool = defineTool({
  name: 'dashboard_query',
  description: 'Store and verify a dashboard result.',
  execute: async (_args, context) => {
    const { ref } = await context.artifacts.put(storedValue);
    const value = await context.artifacts.get(ref);
    if (value?.meta.kind !== 'dataset/rows') throw new Error('Could not read the stored result');
    return 'dashboard result verified';
  },
});

describe('automatic artifact presentation', () => {
  it('preserves the default on bare stores, object-form omission and explicit true', async () => {
    const store = inMemoryArtifacts();
    const { meta } = await store.put(scope, storedValue);
    const values: (ArtifactStore | AgentArtifactsOptions)[] = [
      store,
      { store },
      { store, autoPresent: true },
    ];
    const observations = [];
    for (const artifacts of values) {
      const spy = scripted(call('present', { ref: meta.ref, as: 'table' }), finish);
      const agent = Agent.create({ provider: spy.provider, model: 'mock', artifacts })
        .tool(closedTool)
        .build();
      const watched = observe(agent);
      expect(await agent.run({ message: 'show', identity: scope })).toBe('done');
      expect(spy.requests[0]?.tools?.map((tool) => tool.name)).toContain('present');
      expect(watched.presented).toHaveLength(1);
      expect(JSON.parse(String(watched.results[0]?.result))).toMatchObject({
        presented: true,
        ref: meta.ref,
        as: 'table',
      });
      expect(watched.manifests[0]?.artifacts).toEqual({});
      observations.push({
        requests: spy.requests.map(({ messages, tools }) => ({ messages, tools })),
        payload: watched.manifests[0],
      });
    }
    expect(observations.slice(1)).toEqual([observations[0], observations[0]]);
  });

  it('keeps the host tool menu closed and files a readable recording in the existing scope', async () => {
    const store = inMemoryArtifacts();
    const spy = scripted(call('dashboard_query'), finish);
    const agent = Agent.create({
      provider: spy.provider,
      model: 'mock',
      artifacts: { store, autoPresent: false, recordings: true },
    })
      .tool(closedTool)
      .build();
    const watched = observe(agent);
    expect(await agent.run({ message: 'query', identity: scope })).toBe('done');
    expect(spy.requests.map((request) => request.tools?.map((tool) => tool.name))).toEqual([
      ['dashboard_query'],
      ['dashboard_query'],
    ]);
    expect(watched.results[0]?.result).toBe('dashboard result verified');
    expect(watched.presented).toEqual([]);
    const receipt = watched.minted.find((event) => event.kind === 'recording/run');
    if (!receipt) throw new Error('Expected a recording receipt');
    const saved = await store.get(scope, receipt.ref);
    expect(await store.get({ conversationId: 'another-conversation' }, receipt.ref)).toBeNull();
    const recording = JSON.parse(String(saved?.data)) as {
      events: { type: string; payload: unknown }[];
    };
    expect(recording.events).toContainEqual(
      expect.objectContaining({
        type: 'agentfootprint.agent.run_configured',
        payload: expect.objectContaining({ artifacts: { recordings: true, autoPresent: false } }),
      }),
    );
    expect(watched.manifests[0]?.artifacts).toEqual({ recordings: true, autoPresent: false });
  });

  it('refuses an unsolicited built-in call without looking up the ref', async () => {
    const store = inMemoryArtifacts();
    const head = vi.spyOn(store, 'head');
    const list = vi.spyOn(store, 'list');
    const { provider } = scripted(call('present', { ref: 'art_any', as: 'table' }), finish);
    const agent = Agent.create({
      provider,
      model: 'mock',
      artifacts: { store, autoPresent: false },
    })
      .tool(closedTool)
      .build();
    const watched = observe(agent);
    await agent.run({ message: 'show', identity: scope });
    expect(watched.results[0]).toMatchObject({
      error: true,
      result: expect.stringMatching(/Unknown tool|not served/i),
    });
    expect(watched.presented).toEqual([]);
    expect(head).not.toHaveBeenCalled();
    expect(list).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'uses the fresh Agent option for a saved call (opt-out: %s)',
    async (optOut) => {
      const store = inMemoryArtifacts();
      const { meta } = await store.put(scope, storedValue);
      const seed = scripted(call('present', { ref: meta.ref, as: 'table' }));
      const original = Agent.create({ provider: seed.provider, model: 'mock', artifacts: store })
        .toolMiddleware(approval)
        .build();
      const paused = await original.run({ message: 'show', identity: scope });
      if (!isAskPause(paused)) throw new Error('Expected a saved presentation approval');
      const resumed = Agent.create({
        provider: scripted(finish).provider,
        model: 'mock',
        artifacts: optOut ? { store, autoPresent: false } : store,
      })
        .toolMiddleware(approval)
        .build();
      const watched = observe(resumed);
      const head = vi.spyOn(store, 'head');
      await resumed.resume(
        JSON.parse(JSON.stringify(paused.checkpoint)),
        checkInApproved({ request: pausedRequest(paused), by: 'viewer' }),
      );
      if (optOut) {
        expect(watched.results[0]?.error).toBe(true);
        expect(watched.presented).toEqual([]);
        expect(head).not.toHaveBeenCalled();
        expect(watched.manifests[0]?.artifacts).toEqual({ autoPresent: false });
      } else {
        expect(watched.presented).toHaveLength(1);
        expect(JSON.parse(String(watched.results[0]?.result))).toMatchObject({
          presented: true,
          ref: meta.ref,
        });
      }
    },
  );

  it('keeps placement and its exact payload without suggesting the disabled tool', async () => {
    const store = inMemoryArtifacts();
    const payload = 'data '.repeat(80);
    const { provider, requests } = scripted(call('oversized'), finish);
    const tool = defineTool({
      name: 'oversized',
      description: 'Return large data.',
      execute: () => payload,
    });
    const agent = Agent.create({
      provider,
      model: 'mock',
      artifacts: { store, autoPresent: false, placement: { maxInlineChars: 200 } },
    })
      .tool(tool)
      .build();
    await agent.run({ message: 'collect', identity: scope });
    const message = requests[1]?.messages.find((entry) => entry.role === 'tool');
    const ticket = JSON.parse(String(message?.content)) as {
      ref: string;
      reason: string;
      placed: boolean;
    };
    expect(ticket.placed).toBe(true);
    expect(ticket.reason).toContain("wants 'tool-result/oversized'");
    expect(ticket.reason).not.toContain('present(');
    expect((await store.get(scope, ticket.ref))?.data).toBe(payload);
  });

  it.each([false, true])(
    'keeps an opted-out provider tool’s own result (resumed: %s)',
    async (pausedCall) => {
      const store = inMemoryArtifacts();
      const head = vi.spyOn(store, 'head');
      const build = (...replies: Partial<LLMResponse>[]) => {
        const spy = scripted(...replies);
        const builder = Agent.create({
          provider: spy.provider,
          model: 'mock',
          artifacts: { store, autoPresent: false },
        }).toolProvider({ id: 'host-tools', list: () => [hostPresent] });
        return (pausedCall ? builder.toolMiddleware(approval) : builder).build();
      };
      const first = build(call('present'), finish);
      const firstSeen = observe(first);
      const result = await first.run({ message: 'show', identity: scope });
      let seen = firstSeen;
      if (pausedCall) {
        if (!isAskPause(result)) throw new Error('Expected the provider tool to pause');
        const second = build(finish);
        seen = observe(second);
        await second.resume(
          JSON.parse(JSON.stringify(result.checkpoint)),
          checkInApproved({ request: pausedRequest(result), by: 'viewer' }),
        );
      }
      expect(seen.results[0]?.result).toBe('host result');
      expect(seen.presented).toEqual([]);
      expect(head).not.toHaveBeenCalled();
    },
  );

  it('keeps the existing static reservation and validates JavaScript option values', () => {
    const store = inMemoryArtifacts();
    const provider = mock({ reply: 'done' });
    expect(() =>
      Agent.create({ provider, model: 'mock', artifacts: { store, autoPresent: false } })
        .tool(hostPresent)
        .build(),
    ).toThrow(/'present' is reserved/);
    expect(() =>
      Agent.create({
        provider,
        model: 'mock',
        artifacts: { store, autoPresent: 'off' } as never,
      }).build(),
    ).toThrow(/autoPresent.*boolean/);
    expect(() =>
      Agent.create({ provider, model: 'mock', artifacts: { autoPresent: false } as never }).build(),
    ).toThrow(/autoPresent.*requires an artifact store/);
  });
});
