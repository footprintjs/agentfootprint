/** Run with npm run example examples/features/153-settled-answer.ts. */
import { Agent, defineTool, describedResult } from '../../src/index.js';
import { mock } from '../../src/doors/providers.js';
import { answerDelivery } from '../../src/doors/observe.js';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'features/153-settled-answer',
  title: 'Show a checked answer in chat',
  group: 'features',
  description: 'Display a measured value and explain a missing lookup without forwarding a draft.',
  defaultInput: 'Temperature and rain now?',
  providerSlots: [],
  tags: ['features', 'evidence'],
};

// #region request
const temperature = {
  field: 'tempF',
  checkId: 'temperature',
  tool: 'thermometer',
  origin: 'app',
} as const;
const rain = {
  field: 'rain',
  checkId: 'precipitation',
  tool: 'rain_sensor',
  origin: 'app',
} as const;
// These are the complete tasks offered by the application for a single station.
const tasks = new Map<string, readonly (typeof rain | typeof temperature)[]>([
  ['Temperature now?', [temperature]],
  ['Rain now?', [rain]],
  ['Temperature and rain now?', [temperature, rain]],
] as const);
// #endregion request

export async function run(input: string): Promise<string> {
  const items = tasks.get(input);
  if (!items) return 'Which station reading and date should I check?';
  const reading = 72;
  const provider = mock({
    thinkingMs: 0,
    chunkDelayMs: 0,
    replies: [
      { toolCalls: [{ name: 'thermometer', id: 'sample', args: {} }] },
      JSON.stringify({
        tempF: reading,
        rain: { kind: 'unknown', reason: 'The rain service timed out three times.' },
      }),
    ],
  });
  const agent = Agent.create({ model: 'fixture', provider })
    .tool(
      defineTool({
        name: 'thermometer',
        description: 'Current reading at the station',
        inputSchema: { type: 'object', properties: {} },
        execute: () =>
          describedResult({
            facts: [{ entity: 'station', tempF: reading }],
            provenance: { source: 'thermometer', measuredAt: '2026-12-18T12:00:00Z' },
          }),
      }),
    )
    .claims({
      tempF: { entity: 'station', field: 'tempF' },
      rain: { entity: 'station', field: 'rain' },
    })
    .outputSchema({ parse: (value) => value })
    .answerValidation({
      id: 'station',
      version: '1',
      agentChecks: ['claims'],
      requestedFacts: { requestId: 'station-noon', source: 'app', items },
      validate(value) {
        return {
          checks: [
            {
              id: 'temperature',
              path: '/tempF',
              comparedWith: { call: 'sample', shows: 'support' },
              disposition:
                (value as { tempF?: unknown })?.tempF === reading ? 'checked-pass' : 'checked-fail',
            },
          ],
        };
      },
    })
    .build();
  try {
    // #region delivery
    const final = await answerDelivery(agent, () => agent.run(input), {
      allowed: () => true, // Private fixture. Recheck access in a real host.
      authorizeField(field) {
        if (field === 'tempF') return { label: 'temperature', unit: '°F', scoped: true };
        if (field === 'rain') return { label: 'rain', scoped: true };
        return undefined;
      },
    }).read();
    // Retain the host delivery decision separately from the draft assessment.
    // A verified sentence about temperature cannot verify the draft about rain.
    const delivery = {
      subject: 'delivered',
      kind: final.kind,
      text: 'text' in final ? final.text : undefined,
    };
    return delivery.text ?? delivery.kind;
    // #endregion delivery
  } finally {
    await agent.shutdown();
  }
}
if (isCliEntry(import.meta.url)) {
  run(meta.defaultInput ?? '').then(printResult, (error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
