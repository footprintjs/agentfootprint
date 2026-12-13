/** The transport is local. Inspect what the adapter asks for without an AWS call. */
import { Agent, defineTool } from '../../src/index.js';
import { bedrock } from '../../src/doors/providers.js';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'features/bedrock-single-call',
  title: 'Request one Claude tool call at a time on Bedrock',
  group: 'features',
  description: 'Inspect the automatic choice and model-specific request on a pausing page.',
  defaultInput: null,
  providerSlots: [],
  tags: ['features', 'providers', 'tools'],
};

// #region single-call
const pageOptions = {
  defaultModel: 'us.anthropic.claude-opus-4-8',
  parallelToolCalls: false,
} as const;
// Supply pageOptions to bedrock() on a Claude route that accepts the extension.
// #endregion single-call

export async function run() {
  let request: unknown;
  class Command {
    constructor(readonly input: unknown) {}
  }
  const provider = bedrock({
    ...pageOptions,
    _commands: { Converse: Command, ConverseStream: Command },
    _client: {
      async send(command) {
        if (!(command instanceof Command)) throw new Error('Expected a command.');
        request = command.input;
        return { output: { message: { content: [{ text: 'Example' }] } }, stopReason: 'end_turn' };
      },
    },
  });
  await provider.complete({
    model: 'bedrock',
    messages: [{ role: 'user', content: 'Compare the two largest groups.' }],
    tools: [
      {
        name: 'point',
        description: 'Show one or two marks in order.',
        inputSchema: {
          type: 'object',
          properties: { mark: { type: 'string' }, secondMark: { type: 'string' } },
          required: ['mark'],
        },
      },
    ],
  });
  const direct = request;
  // #region per-run-batching
  const buildAgent = (pausesForPage: boolean) =>
    Agent.create({ provider: { ...provider, stream: undefined }, model: 'bedrock' })
      .configure(() => ({ parallelToolCalls: !pausesForPage }))
      .tool(
        defineTool({
          name: 'point',
          description: 'Show one or two marks in order.',
          inputSchema: { type: 'object', properties: {} },
          execute: () => 'Shown.',
        }),
      )
      .build();
  await buildAgent(false).run({ message: 'Read in bulk.' });
  await buildAgent(true).run({ message: 'Compare the two largest groups.' });
  // #endregion per-run-batching
  return direct;
}

if (isCliEntry(import.meta.url)) {
  run()
    .then(printResult)
    .catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    });
}
