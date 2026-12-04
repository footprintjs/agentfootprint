import { expect, it } from 'vitest';
import { Agent, defineTool } from '../src/index.js';
import { openRecording } from '../src/debug.js';
import { withInitialArgumentConstraint } from '../src/doors/security.js';
import { readCallOccurrenceKey, type InnerOccurrenceAddress } from '../src/lib/callOccurrence.js';
import { recordRun } from '../src/observe.js';
import { mock } from '../src/providers.js';

it.each(['classic', 'dynamic-grouped'] as const)(
  'reopens both exact inner refusals and ordinary siblings under same-ID parents in %s',
  async (reactMode) => {
    const seen: string[] = [];
    const protectedTool = withInitialArgumentConstraint(
      defineTool({
        name: 'protected_lookup',
        description: 'A constrained lookup fixture.',
        inputSchema: {
          type: 'object',
          properties: { mode: { type: 'string' } },
          required: ['mode'],
        },
        execute: () => {
          seen.push('unexpected child entry');
          return 'protected';
        },
      }),
      {
        sourceId: 'fixture',
        argument: 'mode',
        read: () => {
          seen.push('unexpected constraint read');
          return { revision: 'r1', allowed: ['fixture'] };
        },
        admit: (_row, digest) => {
          seen.push('unexpected constraint acknowledgement');
          return digest;
        },
      },
    );
    const ordinary = defineTool({
      name: 'ordinary_lookup',
      description: 'Read an inert fixture.',
      execute: (args) => {
        seen.push(`ordinary:${args.marker}`);
        return 'ordinary';
      },
    });
    const parent = defineTool({
      name: 'compose',
      description: 'Call both fixture tools.',
      execute: async (args, ctx) => {
        await expect(ctx.tools!.call('protected_lookup', { mode: 'fixture' })).rejects.toThrow(
          'Tool argument admission is unavailable.',
        );
        seen.push(`refused:${args.marker}`);
        await ctx.tools!.call('ordinary_lookup', { marker: args.marker });
        return 'parent result';
      },
    });
    const agent = Agent.create({
      model: 'mock',
      reactMode,
      provider: mock({
        replies: [
          {
            toolCalls: [
              { name: 'compose', id: 'same-id', args: { marker: 'first' } },
              { name: 'compose', id: 'same-id', args: { marker: 'second' } },
            ],
          },
          'done',
        ],
      }),
    })
      .tools([parent, protectedTool, ordinary])
      .build();

    const recorder = recordRun(agent);
    try {
      expect(await agent.run({ message: 'Read the fixtures.' })).toContain('done');
      expect(seen).toEqual([
        'refused:first',
        'ordinary:first',
        'refused:second',
        'ordinary:second',
      ]);
      const recording = openRecording(JSON.parse(JSON.stringify(recorder.toRecording())));
      const parents = recording.events!.filter(
        (event) => event.type === 'agentfootprint.stream.tool_start',
      );
      const addresses = parents.map((event) => readCallOccurrenceKey(event.payload));
      expect(addresses).toHaveLength(2);
      expect(addresses.every((value) => typeof value === 'string')).toBe(true);
      expect(new Set(addresses).size).toBe(2);
      const rows = recording.snapshot.sharedState.innerToolCalls as Array<{
        toolCallId: string;
        innerOccurrence: InnerOccurrenceAddress;
        args: Record<string, unknown>;
        ended: string;
        argumentAdmissionRefusal?: string;
      }>;
      const refusals = rows.filter((row) => row.argumentAdmissionRefusal === 'inner-call');
      expect(
        refusals.map((row) => [
          readCallOccurrenceKey(row.innerOccurrence),
          row.innerOccurrence.runId,
          row.innerOccurrence.ordinal,
          row.toolCallId,
          row.ended,
        ]),
      ).toEqual(
        addresses.map((address, index) => [
          address,
          parents[index]?.meta.runId,
          1,
          'same-id#inner-1',
          'refused',
        ]),
      );
      const ordinaryRows = rows.filter((row) => row.ended === 'returned');
      expect(
        ordinaryRows.map((row) => [
          readCallOccurrenceKey(row.innerOccurrence),
          row.innerOccurrence.runId,
          row.innerOccurrence.ordinal,
          row.toolCallId,
          row.args.marker,
        ]),
      ).toEqual(
        addresses.map((address, index) => [
          address,
          parents[index]?.meta.runId,
          2,
          'same-id#inner-2',
          ['first', 'second'][index],
        ]),
      );
      const history = recording.snapshot.sharedState.history as Array<{
        role: string;
        callOccurrenceKey?: unknown;
        calls?: ReadonlyArray<{ toolCallId: string; args: Record<string, unknown> }>;
      }>;
      const delivered = history.filter((message) => message.role === 'tool');
      expect(
        delivered.map((message) => [
          readCallOccurrenceKey(message),
          message.calls?.map((call) => [call.toolCallId, call.args.marker]),
        ]),
      ).toEqual(
        addresses.map((address, index) => [
          address,
          [['same-id#inner-2', ['first', 'second'][index]]],
        ]),
      );
    } finally {
      recorder.stop();
      await agent.shutdown();
    }
  },
);
