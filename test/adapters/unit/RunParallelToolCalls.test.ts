import { describe, expect, it } from 'vitest';
import { Agent, defineTool, isPaused, pauseHere, resumeToolResult } from '../../../src/index.js';
import { anthropic, bedrock } from '../../../src/doors/providers.js';
import { withCircuitBreaker, withFallback, withRetry } from '../../../src/doors/resilience.js';
import type { BedrockConverseCommand } from '../../../src/adapters/llm/BedrockProvider/types.js';
import type { LLMProvider } from '../../../src/provider-contract/types.js';

const model = 'us.anthropic.claude-opus-4-8';
const page = defineTool({
  name: 'panel',
  description: 'Read a panel',
  inputSchema: { type: 'object', properties: {} },
  execute: () => pauseHere({ question: 'Read?' }),
});
const single = { tool_choice: { disable_parallel_tool_use: true } };

class Converse {
  constructor(readonly input: BedrockConverseCommand) {}
}

function transport(parallelToolCalls?: boolean, pause = false) {
  const sent: BedrockConverseCommand[] = [];
  const provider = bedrock({
    parallelToolCalls,
    _commands: { Converse, ConverseStream: Converse },
    _client: {
      async send(command) {
        if (!(command instanceof Converse)) throw new Error('Expected a real command');
        sent.push(command.input);
        const ask = pause && sent.length === 1;
        const content = ask
          ? [{ toolUse: { name: 'panel', toolUseId: 'id', input: {} } }]
          : [{ text: 'ok' }];
        return {
          stopReason: ask ? 'tool_use' : 'end_turn',
          usage: { inputTokens: 1, outputTokens: 1 },
          output: { message: { role: 'assistant', content } },
        };
      },
    },
  });
  return { sent, provider: { ...provider, stream: undefined } };
}

function agentFor(provider: LLMProvider) {
  return Agent.create({ provider, model })
    .configure(({ message }) =>
      message === 'default' ? {} : { parallelToolCalls: message === 'parallel' },
    )
    .tool(page)
    .build();
}

describe('parallelToolCalls belongs to the run', () => {
  it.each([undefined, true, false])(
    'overrides %s for one invocation and restores it',
    async (setting) => {
      const { provider, sent } = transport(setting);
      const agent = agentFor(provider);
      for (const message of ['single', 'parallel', 'default']) await agent.run({ message });
      expect(sent.map((c) => c.additionalModelRequestFields)).toEqual([
        single,
        undefined,
        setting === false ? single : undefined,
      ]);
    },
  );
  it('keeps opposite decisions separate on concurrent agents over one decorated provider', async () => {
    const { provider, sent } = transport();
    const wrapped = withRetry(withCircuitBreaker(withFallback(provider, provider)));
    await Promise.all(['single', 'parallel'].map((message) => agentFor(wrapped).run({ message })));
    expect(sent).toHaveLength(2);
    expect(sent.filter((c) => c.additionalModelRequestFields)).toHaveLength(1);
    expect(sent.find((c) => c.additionalModelRequestFields)?.messages[0].content[0]).toEqual({
      text: 'single',
    });
  });
  it('uses checkpointed false after a JSON round trip and fresh construction', async () => {
    const { provider, sent } = transport(true, true);
    const first = await agentFor(provider).run({ message: 'single' });
    if (!isPaused(first)) throw new Error('Expected a page request');
    const fresh = Agent.create({ provider, model })
      .configure(() => {
        throw Error('never reconfigure');
      })
      .tool(page)
      .build();
    await fresh.resume(
      JSON.parse(JSON.stringify(first.checkpoint)),
      resumeToolResult({ status: 'success', content: 'checked' }),
    );
    expect(sent.map((c) => c.additionalModelRequestFields)).toEqual([single, single]);
  });
  it('keeps the checkpointed single-call setting even without a resolver on the fresh agent', async () => {
    const { provider, sent } = transport(true, true);
    const first = await agentFor(provider).run({ message: 'single' });
    if (!isPaused(first)) throw Error('Expected a page request');
    const fresh = Agent.create({ provider, model }).tool(page).build();
    await fresh.resume(
      JSON.parse(JSON.stringify(first.checkpoint)),
      resumeToolResult({ status: 'success', content: 'checked' }),
    );
    expect(sent.map((c) => c.additionalModelRequestFields)).toEqual([single, single]);
  });
  it('declines an unsupported fallback before either recipient sees a request, except without tools', async () => {
    const { provider, sent } = transport();
    const { carriesParallelToolCalls: ignored, ...unqualified } = provider;
    expect(ignored).toBe(true);
    await expect(
      agentFor(withFallback(provider, unqualified)).run({ message: 'single' }),
    ).rejects.toThrow(/parallelToolCalls/);
    expect(sent).toHaveLength(0);
    await Agent.create({ provider: unqualified, model })
      .configure(() => ({ parallelToolCalls: false }))
      .build()
      .run({ message: 'single' });
    expect(sent).toHaveLength(1);
    expect(sent[0]).not.toHaveProperty('additionalModelRequestFields');
  });
  it('rejects malformed run values before provider execution', async () => {
    const { provider, sent } = transport();
    await expect(
      Agent.create({ provider, model })
        .configure(() => ({ parallelToolCalls: 'false' as never }))
        .tool(page)
        .build()
        .run({ message: 'single' }),
    ).rejects.toThrow(/parallelToolCalls/);
    expect(sent).toHaveLength(0);
  });
  it('uses the same per-request rule on the Messages wire', async () => {
    const seen: unknown[] = [];
    const llm = anthropic({
      parallelToolCalls: false,
      _client: {
        messages: {
          create: async (body: { tool_choice?: unknown }) => {
            seen.push(body.tool_choice);
            return {
              id: 'one',
              type: 'message',
              role: 'assistant',
              model: 'claude-haiku-4-5',
              content: [{ type: 'text', text: 'ok' }],
              stop_reason: 'end_turn',
              usage: { input_tokens: 1, output_tokens: 1 },
            };
          },
        },
      } as never,
    });
    const agent = agentFor({ ...llm, stream: undefined });
    await agent.run({ message: 'parallel' });
    await agent.run({ message: 'single' });
    const named = {
      model: 'claude-haiku-4-5',
      messages: [{ role: 'user', content: 'pick' }],
      tools: [page.schema],
      toolChoice: { type: 'tool', name: 'panel' },
    } as const;
    await llm.complete(named);
    await llm.complete({ ...named, parallelToolCalls: false });
    expect(seen).toEqual([
      undefined,
      { type: 'auto', disable_parallel_tool_use: true },
      { type: 'tool', name: 'panel' },
      { type: 'tool', name: 'panel', disable_parallel_tool_use: true },
    ]);
  });
});
