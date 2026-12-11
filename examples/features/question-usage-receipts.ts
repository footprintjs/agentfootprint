import { Agent } from '../../src/index.js';
import { questionUsage, recordRun } from '../../src/doors/observe.js';
import { invokeModelGateway } from '../../src/doors/providers.js';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'features/question-usage-receipts',
  title: 'Read token usage and an estimated cost for one question',
  group: 'features',
  description:
    'Read the model attempts from a saved run using an offline gateway and fixture rates.',
  defaultInput: 'When does the library open?',
  providerSlots: [],
  tags: ['features', 'observability', 'tokens', 'cost'],
};

export async function run(input: string): Promise<unknown> {
  const gateway = invokeModelGateway({
    baseUrl: 'https://fixture.invalid',
    apiKey: 'offline',
    apiKeyHeader: 'x-api-key',
    model: 'fixture-model',
    fetch: async () =>
      Response.json({
        id: 'fixture-call',
        content: [{ type: 'text', text: 'The library opens at 9 a.m.' }],
        stop_reason: 'end_turn',
        usage: {
          input_tokens: 25,
          output_tokens: 12,
          cache_read_input_tokens: 10,
          cache_creation_input_tokens: 0,
        },
      }),
  });

  // #region question-usage
  const agent = Agent.create({
    provider: { ...gateway, stream: undefined },
    model: 'invoke-model-gateway',
    recordUsageReceipts: true,
  })
    .system('Answer the question briefly.')
    .build();
  const recorder = recordRun(agent);
  try {
    await agent.run({ message: input });
    const saved = JSON.parse(JSON.stringify(recorder.toRecording()));
    return questionUsage([saved], {
      rateCardFor: (provider, model) =>
        provider === 'invoke-model-gateway' && model === 'fixture-model'
          ? {
              source: 'offline example rates',
              effectiveDate: '2026-01-01',
              table: {
                name: 'example',
                pricePerToken: (_model, kind) =>
                  ({
                    input: 2,
                    output: 10,
                    cacheRead: 0.2,
                    cacheWrite: 2.5,
                  }[kind] / 1e6),
              },
            }
          : undefined,
    });
  } finally {
    recorder.stop();
    await agent.shutdown();
  }
  // #endregion question-usage
}

if (isCliEntry(import.meta.url)) {
  run(meta.defaultInput ?? '')
    .then(printResult)
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
