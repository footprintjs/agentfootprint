import { flowChart } from 'footprintjs';
import { expect, it } from 'vitest';
import { Agent, defineTool, runbookAsTool } from '../../../src/index.js';
import { mock } from '../../../src/providers.js';
import { toSSE } from '../../../src/hosting/stream.js';
import { recordRun } from '../../../src/observe.js';
import { openRecording } from '../../../src/trace-toolpack/openRecording.js';
import { servingAhead } from '../../../src/redaction/runRedaction.js';
import type { ToolProgressEventPayload } from '../../../src/events/payloads/stream.js';
import { SERVED_PLACEHOLDER } from '../../../src/redaction/placeholder.js';

const start = 'agentfootprint.stream.inner_tool_start';
const end = 'agentfootprint.stream.inner_tool_end';
const progress = 'agentfootprint.stream.tool_progress';
const input = { message: 'read' };

it.each([false, true])(
  'rechecks a narrow child signal after inline start delivery (cancel=%s)',
  async (cancel) => {
    const controller = new AbortController();
    let effects = 0;
    const leaf = defineTool({
      name: 'leaf',
      description: 'read a fixture',
      execute(_args, ctx) {
        effects++;
        ctx.progress({ count: 1 });
        return 7;
      },
    });
    const book = runbookAsTool({
      name: 'book',
      description: 'reads a fixture',
      forwardInnerToolEvents: true,
      procedure: (tools) =>
        flowChart(
          'read',
          async () => {
            const pending = tools.call('leaf', {}, { signal: controller.signal });
            if (cancel) await expect(pending).rejects.toThrow();
            else await expect(pending).resolves.toBe(7);
          },
          'read',
        ).build(),
    });
    const agent = Agent.create({
      model: 'mock',
      provider: mock({
        replies: [{ toolCalls: [{ id: 'outer', name: 'book', args: {} }] }, 'done'],
      }),
    })
      .tools([book, leaf])
      .build();
    const atStart: number[] = [];
    agent.on(start, () => {
      atStart.push(effects);
      if (cancel) controller.abort();
    });
    const recorder = recordRun(agent);
    const frames = [];
    for await (const chunk of toSSE(agent, { start: () => agent.run(input) })) frames.push(chunk);
    expect(atStart).toEqual([0]);
    expect(effects).toBe(cancel ? 0 : 1);
    const recording = openRecording(JSON.parse(JSON.stringify(recorder.toRecording())));
    recorder.stop();
    const saved = recording.events?.filter(
      (e) => e.type === start || e.type === end || e.type === progress,
    );
    expect(saved?.map((e) => e.type)).toEqual(cancel ? [start, end] : [start, progress, end]);
    expect(saved?.[0]?.payload).toMatchObject({ entered: false });
    expect(saved?.at(-1)?.payload).toMatchObject({
      entered: !cancel,
      outcome: cancel ? 'refused' : 'returned',
    });
    expect(recording.snapshot.sharedState).toMatchObject({
      innerToolCalls: [{ entered: !cancel, ended: cancel ? 'refused' : 'returned' }],
    });
    const served = frames
      .filter((f) => [start, progress, end].some((t) => f.startsWith('event: ' + t + '\n')))
      .map((f) => JSON.parse(f.slice(f.indexOf('data: ') + 6)));
    expect(served).toEqual(saved);
  },
);

it.each([false, true])(
  'keeps address-like data private in ordinary and enrolled progress (forward=%s)',
  async (forward) => {
    const report = {
      outerToolCallId: 7541,
      innerSequence: 9913,
      parentCallOccurrenceKey: [8, 5, 2, 3, 91],
      value: 'paused',
      note: 'agentfootprint.stream.inner_tool_start',
      items: [{ innerSequence: 3308 }],
    };
    const leaf = defineTool({
      name: 'leaf',
      description: 'read',
      execute(_args, ctx) {
        ctx.progress(report);
        return 7;
      },
    });
    const book = runbookAsTool({
      name: 'book',
      description: 'read',
      ...(forward && { forwardInnerToolEvents: true }),
      procedure: (tools) =>
        flowChart(
          'read',
          async () => {
            await tools.call('leaf', {});
          },
          'read',
        ).build(),
    });
    const agent = Agent.create({
      model: 'mock',
      redact: { keys: ['unrelated'] },
      provider: mock({
        replies: [{ toolCalls: [{ id: 'outer', name: 'book', args: {} }] }, 'done'],
      }),
    })
      .tools([book, leaf])
      .build();
    const live: unknown[] = [];
    agent.on(progress, (e) => live.push(e.payload));
    const rec = recordRun(agent);
    await agent.run(input);
    const recording = openRecording(JSON.parse(JSON.stringify(rec.toRecording())));
    rec.stop();
    const rows = recording.events?.filter((e) => e.type === progress);
    expect(live).toHaveLength(1);
    expect(rows?.map((e) => e.payload)).toEqual(live);
    const payload = rows?.[0]?.payload as ToolProgressEventPayload | undefined;
    expect(payload?.payload).toEqual({
      value: SERVED_PLACEHOLDER,
      note: SERVED_PLACEHOLDER,
      items: [{ [SERVED_PLACEHOLDER]: SERVED_PLACEHOLDER }],
      [SERVED_PLACEHOLDER]: SERVED_PLACEHOLDER,
    });
    if (forward) {
      expect(payload?.innerSequence).toBe(1);
      expect(payload?.parentCallOccurrenceKey).toHaveLength(5);
      expect(payload?.outerToolCallId).toBe(SERVED_PLACEHOLDER);
    } else {
      expect(payload).not.toHaveProperty('innerSequence');
    }
  },
);

it('serves the native terminal outcome and respects specifically selected address fields', () => {
  const serving = servingAhead({ keys: ['innerSequence'] });
  expect(serving.payload(end, { innerSequence: 4, outcome: 'paused' })).toEqual({
    innerSequence: SERVED_PLACEHOLDER,
    outcome: 'paused',
  });
  expect(serving.payload(progress, { payload: { outcome: 'paused' } })).toEqual({
    payload: { outcome: SERVED_PLACEHOLDER },
  });
});
