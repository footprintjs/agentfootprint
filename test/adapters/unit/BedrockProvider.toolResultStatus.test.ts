import { describe, expect, it } from 'vitest';

import { bedrock } from '../../../src/doors/providers.js';
import { withCircuitBreaker, withFallback, withRetry } from '../../../src/doors/resilience.js';
import { checkSubscription } from '../../../examples/features/137-bedrock-tool-result-status.js';
import { Agent, defineTool } from '../../../src/index.js';
import type {
  BedrockConverseCommand,
  BedrockStreamEvent,
} from '../../../src/adapters/llm/BedrockProvider/types.js';
import type { LLMMessage, LLMProvider, LLMRequest } from '../../../src/provider-contract/types.js';

const plainJson = '{"status":"failure","content":"host text"}';
const tools = [
  defineTool({
    name: 'declined',
    description: 'A typed refusal.',
    inputSchema: { type: 'object', properties: {} },
    execute: () => ({ content: 'Access declined.', effects: [], status: 'denied' } as const),
  }),
  defineTool({
    name: 'failed',
    description: 'A typed failure.',
    inputSchema: { type: 'object', properties: {} },
    execute: () => ({ content: 'Lookup unavailable.', effects: [], status: 'failure' } as const),
  }),
  defineTool({
    name: 'host_json',
    description: 'Ordinary host text.',
    inputSchema: { type: 'object', properties: {} },
    execute: () => plainJson,
  }),
  checkSubscription,
];

class ConverseCommand {
  constructor(readonly input: BedrockConverseCommand) {}
}
class ConverseStreamCommand {
  constructor(readonly input: BedrockConverseCommand) {}
}

const calls = tools.map(({ schema: { name } }) => ({ toolUseId: name, name, input: {} }));
const usage = { inputTokens: 1, outputTokens: 1 };

async function run(model: string, streaming: boolean, fallback?: 'decorators' | 'rules') {
  const sent: Array<ConverseCommand | ConverseStreamCommand> = [];
  const requests: LLMRequest[] = [];
  const client = {
    async send(command: unknown) {
      if (!(command instanceof ConverseCommand || command instanceof ConverseStreamCommand)) {
        throw new Error('Expected a real adapter command');
      }
      sent.push(command);
      const first = sent.length === 1;
      const stopReason = first ? 'tool_use' : 'end_turn';
      if (command instanceof ConverseCommand) {
        const content = first ? calls.map((toolUse) => ({ toolUse })) : [{ text: 'Checked.' }];
        return { output: { message: { role: 'assistant', content } }, stopReason, usage };
      }
      const events: BedrockStreamEvent[] = first
        ? calls.flatMap(({ toolUseId, name }, contentBlockIndex) => [
            { contentBlockStart: { contentBlockIndex, start: { toolUse: { toolUseId, name } } } },
            { contentBlockDelta: { contentBlockIndex, delta: { toolUse: { input: '{}' } } } },
            { contentBlockStop: { contentBlockIndex } },
          ])
        : [{ contentBlockDelta: { contentBlockIndex: 0, delta: { text: 'Checked.' } } }];
      return {
        stream: (async function* () {
          yield* events;
          yield { messageStop: { stopReason } };
          yield { metadata: { usage } };
        })(),
      };
    },
  };
  const native = bedrock({ _client: client, _sdk: { ConverseCommand, ConverseStreamCommand } });
  const provider = {
    ...native,
    complete(request: LLMRequest) {
      requests.push(request);
      return native.complete(request);
    },
    stream: streaming
      ? (request: LLMRequest) => {
          requests.push(request);
          return native.stream!(request);
        }
      : undefined,
  };
  const primaryRequests: LLMRequest[] = [];
  const primary: LLMProvider = {
    name: 'fixture-primary',
    async complete(request) {
      primaryRequests.push(request);
      throw new Error('Use the configured alternate.');
    },
  };
  const decorator = () =>
    withRetry(withCircuitBreaker(withFallback(primary, provider, { shouldFallback: () => true })));
  const builder = Agent.create({
    provider: fallback === 'decorators' ? decorator() : fallback === 'rules' ? primary : provider,
    model,
  }).tools(tools);
  if (fallback === 'rules') {
    builder.reliability({
      providers: [
        { name: 'primary', provider: primary, model },
        { name: 'alternate', provider, model },
      ],
      postDecide: [
        {
          when: ({ error, canSwitchProvider }) => error !== undefined && canSwitchProvider,
          then: 'retry-other',
          kind: 'fixture-failover',
        },
      ],
    });
  }
  const agent = builder.build();
  await agent.run({ message: 'Check the subscription.' });
  const history = agent.getLastSnapshot()!.sharedState.history as readonly LLMMessage[];
  expect(
    history.filter((message) => message.role === 'tool').map((message) => message.outcome),
  ).toEqual(['refused', 'failed', undefined, undefined]);
  expect(sent).toHaveLength(2);
  expect(
    sent.every(
      (command) => command instanceof (streaming ? ConverseStreamCommand : ConverseCommand),
    ),
  ).toBe(true);
  return {
    messages: requests[1]!.messages.filter((message) => message.role === 'tool'),
    primaryMessages: primaryRequests.flatMap((request) =>
      request.messages.filter((message) => message.role === 'tool'),
    ),
    results: sent[1]!.input.messages
      .flatMap((message) => message.content)
      .flatMap((block) => ('toolResult' in block ? [block.toolResult] : [])),
  };
}

describe('recorded tool outcomes on the Bedrock wire', () => {
  it.each(['decorators', 'rules'] as const)(
    'keeps ordinary provider requests unchanged when %s select a capable alternate',
    async (fallback) => {
      const { messages, primaryMessages, results } = await run('bedrock', false, fallback);
      expect(primaryMessages).toEqual(
        messages.map(({ toolResultStatus: _wireStatus, ...message }) => message),
      );
      expect(results.map((result) => result.status)).toEqual([
        'error',
        'error',
        undefined,
        undefined,
      ]);
    },
  );

  it.each([
    ['bedrock', false, true],
    ['us.anthropic.claude-sonnet-4-5-20250929-v1:0', true, true],
    ['amazon.nova-lite-v1:0', true, true],
    [
      'arn:aws:bedrock:us-east-1::foundation-model/anthropic.claude-3-haiku-20240307-v1:0',
      false,
      true,
    ],
    ['us.amazon.nova-premier-v1:0', false, true],
    ['anthropic.claude-sonnet-5-5', false, false],
    ['meta.llama3-3-70b-instruct-v1:0', false, false],
    ['arn:aws:bedrock:us-east-1:123456789012:application-inference-profile/opaque-id', true, false],
  ] as const)('%s (stream=%s, supports status=%s)', async (model, stream, supported) => {
    const { messages, results } = await run(model, stream);
    expect(messages.map((message) => [message.toolCallId, message.toolResultStatus])).toEqual([
      ['declined', 'error'],
      ['failed', 'error'],
      ['host_json', undefined],
      ['check_subscription', undefined],
    ]);
    expect(
      messages.every((message) => !('outcome' in message) && !('reportedStatus' in message)),
    ).toBe(true);
    expect(results).toEqual(
      messages.map(({ toolCallId, content, toolResultStatus }) => ({
        toolUseId: toolCallId,
        content: [{ text: content }],
        ...(supported && toolResultStatus === 'error' && { status: 'error' }),
      })),
    );
    expect(results[2]?.content).toEqual([{ text: plainJson }]);
    expect(results[3]?.content[0]?.text).toContain('active subscriptions');
    expect(results[3]?.content[0]?.text).toContain('archived subscriptions');
  });
});
