import { Agent } from '../../src/index.js';
import { invokeModelGateway } from '../../src/doors/providers.js';
import { decisionRecorder } from '../../src/doors/observe.js';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'features/150-native-decisions',
  title: 'Read gateway attempts and decisions',
  group: 'features',
  description: 'One local gateway response and its bounded native decision trace.',
  defaultInput: 'Read the current status.',
  providerSlots: [],
  tags: ['recording', 'provider'],
};

export async function run(message: string) {
  const gateway = invokeModelGateway({
    baseUrl: 'https://example.invalid',
    apiKey: 'fixture-only',
    apiKeyHeader: 'x-example',
    fetch: async () =>
      Response.json({
        role: 'assistant',
        type: 'message',
        content: [{ type: 'text', text: 'Ready.' }],
        stop_reason: 'end_turn',
        usage: { input_tokens: 3, output_tokens: 1 },
      }),
  });
  const provider = { name: gateway.name, complete: gateway.complete.bind(gateway) };
  const model = 'us.anthropic.claude-haiku-4-5-20251001-v1:0';
  // #region decisions
  const trace = decisionRecorder(128);
  const agent = Agent.create({ provider, model, recordGatewayAttempts: true }).watch(trace).build();
  try {
    const answer = await agent.run({ message });
    return { answer, decisions: trace.read() };
  } finally {
    await agent.shutdown();
  }
  // #endregion decisions
}

if (isCliEntry(import.meta.url))
  run(meta.defaultInput ?? '')
    .then(printResult)
    .catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    });
