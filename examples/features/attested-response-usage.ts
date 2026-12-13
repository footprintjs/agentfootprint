import { Agent } from '../../src/index.js';
import { questionUsage } from '../../src/doors/observe.js';
import type { LLMProvider } from '../../src/doors/providers.js';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'features/attested-response-usage',
  title: 'Read explicitly attested usage from a final provider response',
  group: 'features',
  description:
    'A local provider simulates attested counters for a single response without reporting them through a hook.',
  defaultInput: 'When does the library open?',
  providerSlots: [],
  tags: ['features', 'observability', 'tokens'],
};

// #region attest-response-usage
const provider: LLMProvider = {
  name: 'fixture-provider',
  async complete() {
    // Simulated counters. A live adapter must use measured values from this attempt.
    return {
      content: 'The library opens at 9 a.m.',
      toolCalls: [],
      stopReason: 'end_turn',
      usage: { input: 5, output: 3, cacheRead: 2, inputBasis: 'fresh', final: true },
      // Cache write stays unknown because the transport omitted that count.
    };
  },
};
// #endregion attest-response-usage

export async function run(input: string) {
  const agent = Agent.create({
    provider,
    model: 'fixture-model',
    recordUsageReceipts: true,
  }).build();
  try {
    await agent.run({ message: input });
    return questionUsage([agent.getLastSnapshot()]);
  } finally {
    await agent.shutdown();
  }
}

if (isCliEntry(import.meta.url)) {
  run(meta.defaultInput ?? '')
    .then(printResult)
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
