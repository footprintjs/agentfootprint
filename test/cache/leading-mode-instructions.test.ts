import { expect, it } from 'vitest';
import { Agent } from '../../src/index.js';
import { createCapturedRequestReplay } from '../../src/observe.js';
import type { LLMRequest } from '../../src/provider-contract/types.js';
import { bedrock } from '../../src/doors/providers.js';

class ConverseCommand {
  constructor(readonly input: { readonly system?: readonly unknown[] }) {}
}
class ConverseStreamCommand extends ConverseCommand {}

function bedrockFixture() {
  const sent: ConverseStreamCommand['input'][] = [];
  const provider = bedrock({
    _sdk: { ConverseCommand, ConverseStreamCommand },
    _client: {
      async send(command: ConverseStreamCommand) {
        expect(command).toBeInstanceOf(ConverseStreamCommand);
        sent.push(command.input);
        return {
          stream: (async function* () {
            yield { contentBlockDelta: { contentBlockIndex: 0, delta: { text: 'OK' } } };
            yield { messageStop: { stopReason: 'end_turn' } };
            yield { metadata: { usage: { inputTokens: 1, outputTokens: 1 } } };
          })(),
        };
      },
    } as never,
  });
  return { provider, sent };
}

it('keeps static mode rules before the cache point and per-turn guidance after it', async () => {
  const { provider, sent } = bedrockFixture();
  const modeRules = 'Mode: screen. Read the selected mark before asking for a label.';
  const base = 'Stable application instructions. '.repeat(300).trim();
  const stable = [modeRules, base].join('\n\n');
  const agent = Agent.create({
    provider,
    contextBudget: { systemPrompt: 15_000 },
    model: 'us.anthropic.claude-sonnet-4-6',
  })
    .system(base)
    .configure(({ defaults, message }) => ({
      instructions: [modeRules, defaults.instructions].filter(Boolean).join('\n\n'),
      appendedInstructions: message === 'Question one' ? 'View A' : 'View B',
    }))
    .build();
  await agent.run({ message: 'Question one' });
  await agent.run({ message: 'Question two' });
  expect(sent.map(({ system }) => system)).toEqual([
    [{ text: stable }, { cachePoint: { type: 'default' } }, { text: '\n\nView A' }],
    [{ text: stable }, { cachePoint: { type: 'default' } }, { text: '\n\nView B' }],
  ]);
});

it('replays the same Bedrock SDK command data and changes only the system prompt for a reorder', async () => {
  const { provider, sent } = bedrockFixture();
  const separator = '\n\n';
  const systemPieces = [
    { id: 'base', text: 'Start right here.' },
    { id: 'run-append', text: 'End over there.' },
  ];
  const original: LLMRequest = {
    model: 'us.anthropic.claude-sonnet-4-6',
    systemPrompt: systemPieces.map(({ text }) => text).join(separator),
    messages: [{ role: 'user', content: 'Give one label.' }],
    tools: [{ name: 'pick', description: 'Pick one label.', inputSchema: { type: 'object' } }],
    maxTokens: 13,
    temperature: 0.25,
  };
  for await (const _chunk of provider.stream!(original)) {
    /* Drain the original request. */
  }
  const replay = createCapturedRequestReplay({
    requestJson: JSON.stringify(original),
    systemPieces,
    separator,
    adapter: provider,
    method: 'stream',
  });
  await replay.ablationRunner([], { seed: 0 });
  await replay.armRunner({ id: 'moved', systemOrder: ['run-append', 'base'] }, { seed: 0 });
  expect(sent).toHaveLength(3);
  expect(JSON.stringify(sent[1])).toBe(JSON.stringify(sent[0]));
  expect(sent[2]).toEqual({
    ...sent[0],
    system: [{ text: 'End over there.\n\nStart right here.' }],
  });
});
