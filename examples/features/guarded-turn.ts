/** Run with npm run example examples/features/guarded-turn.ts. */
import { Agent, defineTool, describedResult } from '../../src/index.js';
import { mock } from '../../src/doors/providers.js';
import { guardedTurn } from '../../src/doors/observe.js';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'features/guarded-turn',
  title: 'Share checked facts across chat and handoff',
  group: 'features',
  description:
    'Plan a whole request and deliver the same checked facts without drafting a second answer.',
  defaultInput: 'Show wind and rain.',
  providerSlots: [],
  tags: ['features', 'evidence'],
};

function station() {
  const provider = mock({
    thinkingMs: 0,
    chunkDelayMs: 0,
    replies: [
      { toolCalls: [{ name: 'anemometer', id: 'reading', args: {} }] },
      JSON.stringify({ wind: 0, note: 'Rain sensor failed.' }),
    ],
  });
  return Agent.create({ model: 'fixture', provider })
    .tool(
      defineTool({
        name: 'anemometer',
        description: 'Wind speed at the selected station',
        inputSchema: { type: 'object', properties: {} },
        execute: () =>
          describedResult({
            facts: [{ entity: 'station', wind: 0 }],
            provenance: { source: 'anemometer', measuredAt: '2026-12-18T12:00:00Z' },
          }),
      }),
    )
    .outputSchema({ parse: (value) => value })
    .claims({
      wind: { entity: 'station', field: 'wind' },
      rain: { entity: 'station', field: 'rain' },
    });
}
export async function run(input: string): Promise<string> {
  // #region guarded
  const turn = guardedTurn(input, {
    catalog: {
      requestId: 'station-noon',
      frames: [{ prefix: 'Show ', suffix: '.' }],
      fields: [
        {
          names: ['wind', 'wind speed'],
          fact: { field: 'wind', tool: 'anemometer', checkId: 'speed' },
        },
        { names: ['rain'], fact: { field: 'rain', tool: 'rain_sensor', checkId: 'rain' } },
      ],
    },
    create: station,
    validation: {
      id: 'weather',
      version: '1',
      validate(value) {
        const observed = (value as { wind?: unknown })?.wind;
        return {
          checks:
            observed === undefined
              ? []
              : [
                  {
                    id: 'speed',
                    path: '/wind',
                    comparedWith: { call: 'reading', shows: 'support' },
                    disposition: observed === 0 ? 'checked-pass' : 'checked-fail',
                  },
                ],
        };
      },
    },
    // Local fixture. Production hosts recheck the recipient and each field.
    allowed: () => true,
    whatWasChecked: {
      allow: (surface) => surface === 'answer',
      sourceLabel: (field) => (field === 'wind' ? 'Station instrument' : undefined),
    },
    allowSurface: (surface) => surface === 'answer' || surface === 'handoff',
    authorizeField: (field) =>
      field === 'wind'
        ? { label: 'wind speed', unit: 'km/h', scoped: true }
        : field === 'rain'
        ? { label: 'rain', scoped: true }
        : undefined,
  });
  const first = await turn.read();
  const next = await turn.read('handoff');
  const lines = turn.notes('answer');
  // The handoff received the same answer with no grant to see extra details.
  if (turn.notes('handoff')) throw new Error('Unexpected handoff details.');
  // #endregion guarded
  const messages = [first, next].map((reply) => ('text' in reply ? reply.text : reply.kind));
  return [...messages, ...(lines ? ['What was checked', ...lines] : [])].join('\n');
}
if (isCliEntry(import.meta.url))
  run(meta.defaultInput ?? '').then(printResult, (error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
