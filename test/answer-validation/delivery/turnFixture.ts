import { vi } from 'vitest';
import { Agent, defineTool, describedResult } from '../../../src/index.js';
import { mock } from '../../../src/doors/providers.js';
import { type GuardedTurnOptions } from '../../../src/doors/observe.js';
import { input } from '../correction/fixture.js';

export const question = 'temperature and rain';
export const current = 'temperature';
export const priorAction = { input: { ...input, challenged: false }, allowed: () => true };
export function fixture(value = 72, twin = false) {
  const execute = vi.fn(() =>
    describedResult({
      facts: [{ entity: 'station', tempF: 72, ...(twin && { rain: 72 }) }],
      provenance: { source: 'thermometer', measuredAt: '2026-12-18T12:00:00Z' },
    }),
  );
  const create = vi.fn(() =>
    Agent.create({
      model: 'fixture',
      provider: mock({
        thinkingMs: 0,
        chunkDelayMs: 0,
        replies: [
          { toolCalls: [{ name: 'thermometer', id: 'sample', args: {} }] },
          JSON.stringify({
            tempF: value,
            ...(twin && { rain: value }),
            reason: 'UNSAFE fabricated tool history',
          }),
        ],
      }),
    })
      .tool(
        defineTool({
          name: 'thermometer',
          description: 'Current reading',
          inputSchema: { type: 'object', properties: {} },
          execute,
        }),
      )
      .claims({
        tempF: { entity: 'station', field: 'tempF' },
        rain: { entity: 'station', field: 'rain' },
      })
      .outputSchema({ parse: (v) => v }),
  );
  const options: GuardedTurnOptions = {
    catalog: {
      requestId: 'today',
      fields: [
        {
          names: ['temperature'],
          fact: { field: 'tempF', checkId: 'temperature', tool: 'thermometer' },
        },
        {
          names: ['rain'],
          fact: { field: 'rain', checkId: 'rain', tool: twin ? 'thermometer' : 'rain_sensor' },
        },
      ],
    },
    create,
    allowed: () => true,
    allowSurface: () => true,
    authorizeField: (field) => ({
      label: field === 'tempF' ? 'temperature' : 'rain',
      scoped: true,
    }),
    validation: {
      id: 'weather',
      version: '1',
      validate(v) {
        return {
          checks: [
            ...(twin
              ? [
                  {
                    id: 'rain',
                    path: '/rain',
                    comparedWith: { call: 'sample', shows: 'support' as const },
                    disposition:
                      (v as { rain?: unknown })?.rain === 72
                        ? ('checked-pass' as const)
                        : ('checked-fail' as const),
                  },
                ]
              : []),
            {
              id: 'temperature',
              path: '/tempF',
              comparedWith: { call: 'sample', shows: 'support' },
              disposition:
                (v as { tempF?: unknown })?.tempF === 72 ? 'checked-pass' : 'checked-fail',
            },
          ],
        };
      },
    },
  };
  return { options, execute, create };
}
export async function chunks(s: AsyncIterable<string>) {
  const all = [];
  for await (const text of s) all.push(text);
  return all;
}
