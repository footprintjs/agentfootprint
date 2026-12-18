/** Run with npm run example examples/features/152-declared-time-claim.ts. */
import {
  Agent,
  defineTool,
  describedResult,
  type TimeClaimOccurrence,
  type TimeClaimOptions,
} from '../../src/index.js';
import { mock } from '../../src/doors/providers.js';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'features/152-declared-time-claim',
  title: 'Check a full-day claim against a one-hour read',
  group: 'features',
  description: 'Keep the original verdict and the corrected interval on one authorized read.',
  defaultInput: 'What was the reading for the full 24 hours?',
  providerSlots: [],
  tags: ['features', 'evidence', 'time'],
};

export async function run(input: string): Promise<string> {
  // This offline example has one fixed, authorized reading per run.
  const day = { from: '2026-12-17T00:00:00Z', to: '2026-12-18T00:00:00Z' };
  const hour = { from: '2026-12-17T23:00:00Z', to: day.to };
  const full = 'The reading applies to all 24 hours.';
  const partial = 'The reading applies to only the final hour.';
  let issued: TimeClaimOccurrence | undefined;
  const tool = defineTool({
    name: 'read',
    description: 'Read lab latency',
    inputSchema: {
      type: 'object',
      properties: { start: { type: 'integer' }, end: { type: 'integer' } },
    },
    askOrAssume: { start: { ask: 'From when?' }, end: { ask: 'Until when?' } },
    period: {
      forms: [
        {
          kind: 'bounds',
          from: { argument: 'start', as: 'epoch-ms' },
          to: { argument: 'end', as: 'epoch-ms', edge: 'exclusive' },
        },
      ],
    },
    retryIdentity({ toolCallId, callOccurrenceKey }) {
      issued = { toolCallId, callOccurrenceKey };
      return { proposal: 'lab-reading' };
    },
    execute() {
      const end = '2026-12-17T23:59:59.999Z';
      return describedResult({
        facts: [{ entity: 'Lab', latency: 125 }],
        provenance: { source: 'fixture', measuredAt: day.to },
        period: { queried: { from: hour.from, to: end }, held: { from: day.from, to: end } },
      });
    },
  });
  const provider = mock({
    replies: [{ toolCalls: [{ id: 'one', name: 'read', args: {} }] }, full, partial],
  });
  // #region timeClaim
  const timeClaim: TimeClaimOptions = {
    id: 'reading',
    tool: 'read',
    subject: 'Lab',
    metric: 'latency',
    unit: 'ms',
    aggregation: 'mean',
    revision: 'r1',
    allowed(call) {
      const grant = issued;
      return (
        grant !== undefined &&
        grant.toolCallId === call.toolCallId &&
        grant.callOccurrenceKey.every((part, i) => part === call.callOccurrenceKey[i])
      );
    },
    read(draft) {
      if (draft === full) return { ...day, durationStart: draft.indexOf('24') };
      if (draft === partial) return hour;
      return undefined;
    },
  };
  const agent = Agent.create({ provider, model: 'offline' })
    .tool(tool)
    .time({ zone: 'UTC' })
    .namesAndNumbersFromEvidence({ posture: 'guard', timeClaim })
    .build();
  // #endregion timeClaim
  try {
    const answer = await agent.run({ message: input, time: { now: day.to, window: day } });
    const decisions = (await agent.assessment())?.timeScope;
    if (decisions?.[0]?.status !== 'overclaim' || decisions[1]?.repair !== 'repaired')
      throw new Error('Expected a verified correction on the original read.');
    return String(answer);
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
