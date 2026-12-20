/** Run with npm run example examples/features/140-tool-field-verification.ts. */
import { Agent, defineTool, toolFieldVerification } from '../../src/index.js';
import { mock } from '../../src/doors/providers.js';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'features/140-tool-field-verification',
  title: 'Check fields against one tool result',
  group: 'features',
  description: 'Verify the station name, sample count and depth against the same reading.',
  defaultInput: 'Which station reported, how many samples and how deep?',
  providerSlots: [],
  tags: ['features', 'evidence'],
};

// #region fields
export async function run(input: string): Promise<string> {
  // The tool and the verifier share a receipt scoped to this invocation.
  const values = { station: 'A.1', samples: 12, depth_m: 3.5, flooded: false };
  const revision = 'survey7';
  let issued: string | undefined;
  const read = defineTool({
    name: 'read_station',
    description: 'Read the authorized station.',
    inputSchema: {
      type: 'object',
      properties: { station: { type: 'string' } },
      required: ['station'],
    },
    execute(_args, ctx) {
      issued = ctx.toolCallId;
      return values;
    },
  });
  const plan = toolFieldVerification({
    task: 'survey',
    revision,
    source: { mode: 'tool', name: 'read_station' },
    projection: 'served',
    target: { field: 'station', argument: 'station', value: 'A.1' },
    fields: [
      { key: 'station', kind: 'text' },
      { key: 'samples', kind: 'count' },
      { key: 'depth_m', kind: 'measurement' },
      { key: 'flooded', kind: 'boolean' },
    ],
    allowed: (id) => issued !== undefined && (id === undefined || id === issued),
    read: (occurrence) =>
      occurrence === issued ? { occurrence, revision, values: {} } : undefined,
  });
  const provider = mock({
    replies: [
      { toolCalls: [{ id: 'sample7', name: 'read_station', args: { station: 'A.1' } }] },
      { content: '{"station":"A.1","samples":"12","depth_m":35,"flooded":true}' },
    ],
  });
  const agent = Agent.create({ model: 'offline', provider })
    .tool(read)
    .outputSchema({
      parse(value) {
        const {
          station,
          samples: count,
          depth_m,
          flooded,
        } = value as {
          station: string;
          samples: number | string;
          depth_m: number;
          flooded: boolean;
        };
        const samples = typeof count === 'string' && /^\d+$/.test(count) ? Number(count) : count;
        if (
          typeof station !== 'string' ||
          typeof samples !== 'number' ||
          !Number.isSafeInteger(samples) ||
          typeof flooded !== 'boolean' ||
          !Number.isFinite(depth_m)
        )
          throw new Error('Invalid reading');
        return { station, samples, depth_m, flooded };
      },
    })
    .answerVerification(plan)
    .build();
  try {
    const answer = await agent.run(input);
    const report = agent.answerValidation();
    if (report?.status === 'passed') return String(answer);
    const history = report?.parserHistory;
    const fields = history?.fields.map(({ checkIndex, change }) => ({
      path: report?.checks[checkIndex]?.path,
      change,
    }));
    return JSON.stringify({ checks: report?.checks, attempt: history?.attempt, fields });
  } finally {
    await agent.shutdown();
  }
}
// #endregion fields

if (isCliEntry(import.meta.url)) {
  run(meta.defaultInput ?? '').then(printResult, (error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
