import { describe, expect, it } from 'vitest';
import type { CacheStrategy } from '../../src/cache/types.js';
import { Agent, defineTool, epochAt, receiptAt } from '../../src/index.js';
import { defineSkill, skillGraph } from '../../src/doors/context.js';
import { mock } from '../../src/doors/providers.js';
import { promptBreakdownAt, recordRun } from '../../src/observe.js';

const skillText = 'PRIVATE skill with é and "quotes"';
const memoryText = 'PRIVATE memory 🌱';
const toolText = 'PRIVATE result\nnext line';
const byteContent = (text: string) => Buffer.byteLength(JSON.stringify(text)) - 2;

function build(
  options: {
    cacheStrategy?: CacheStrategy;
    recordReceipt?: boolean;
    redact?: { keys: string[] };
  } = {},
) {
  const provider = mock({
    replies: [{ toolCalls: [{ id: 'call', name: 'sample', args: {} }] }, { content: 'done' }],
  });
  const skill = defineSkill({
    id: 'sample-skill',
    description: 'Use the sample guide',
    body: skillText,
  });
  return Agent.create({ ...options, provider, model: 'mock' })
    .system('PRIVATE instructions')
    .skillGraph(skillGraph().entry(skill).build())
    .injection({
      id: 'memo',
      flavor: 'memory',
      trigger: { kind: 'always' },
      inject: { systemPrompt: memoryText },
    })
    .tool(
      defineTool({
        name: 'sample',
        description: 'PRIVATE schema',
        inputSchema: { type: 'object', properties: {} },
        execute: () => toolText,
      }),
    )
    .build();
}

async function capture(message: string, options: Parameters<typeof build>[0] = {}) {
  const agent = build(options);
  const recording = recordRun(agent);
  try {
    await agent.run({ message });
    return {
      live: agent.getSnapshot()!,
      saved: JSON.parse(JSON.stringify(recording.toRecording())).snapshot,
    };
  } finally {
    recording.stop();
    await agent.shutdown();
  }
}

describe('prepared prompt breakdown', () => {
  it('reconciles two different questions under one skill with the original per-call measurement', async () => {
    const skillSizes = new Set<number | undefined>();
    for (const question of ['PRIVATE short?', 'PRIVATE a longer question 🌱?']) {
      const { live, saved } = await capture(question);
      for (const epoch of [1, 2]) {
        const result = promptBreakdownAt(saved, epoch);
        expect(result).toEqual(promptBreakdownAt(live, epoch));
        expect(result.status).toBe('measured');
        if (result.status !== 'measured') throw Error(result.reason);
        const receipt = receiptAt(live, epoch)!;
        expect(result.call).toEqual({ runId: receipt.basis.runId, epoch: receipt.basis.epoch });
        const measured = receipt.requestMeasurement!;
        if (measured.status !== 'measured') throw Error('Missing original measurement');
        expect(result.total).toMatchObject(measured.total);
        expect(result.components.toolDefinitions).toMatchObject(measured.slots.tools!);
        skillSizes.add(result.components.skills?.jsonBytes);
        expect(result.components.skills?.jsonBytes).toBeGreaterThanOrEqual(byteContent(skillText));
        expect(result.components.baseInstructions?.jsonBytes).toBeGreaterThanOrEqual(
          byteContent('PRIVATE instructions'),
        );
        expect(result.components.conversationMemory?.jsonBytes).toBe(byteContent(memoryText));
        expect(result.components.chat?.jsonBytes).toBe(byteContent(question));
        if (epoch === 1) expect(result.components.toolResults).toBeUndefined();
        if (epoch === 2)
          expect(result.components.toolResults?.jsonBytes).toBe(byteContent(toolText));
        expect(JSON.stringify(result)).not.toContain('PRIVATE');
        for (const key of ['jsonChars', 'jsonBytes'] as const) {
          expect(
            Object.values(result.components).reduce((n, v) => n + v[key], result.unassigned[key]),
          ).toBe(result.total[key]);
        }
        expect(result.total.estimatedTokens).toBe(Math.ceil(measured.total.jsonChars / 4));
      }
    }
    expect(skillSizes.size).toBe(1);
  });
  it.each([1, 2])(
    'requires recorded iteration evidence even if call %i has ordinal one',
    async (epoch) => {
      const { saved } = await capture('Private question');
      const call = epochAt(saved, epoch)!;
      const partial = { runId: saved.runId, commitLog: [call.log[call.callIdx]] };
      expect(epochAt(partial, 1)?.callRuntimeStageId).toBe(call.callRuntimeStageId);
      expect(promptBreakdownAt(saved, epoch)).toMatchObject({
        status: 'measured',
        call: { runId: saved.runId, epoch },
      });
      expect(promptBreakdownAt(partial, 1)).toEqual({
        status: 'unavailable',
        reason: 'invalid-evidence',
      });
    },
  );

  it('requires the selected recording to own the receipt before returning counts', async () => {
    const { saved } = await capture('Short');
    const { saved: other } = await capture('A distinctly longer question');
    const foreign = receiptAt(other, 1)!;
    expect(foreign.basis.runId).not.toBe(saved.runId);
    expect(foreign.requestMeasurement).not.toEqual(receiptAt(saved, 1)?.requestMeasurement);
    const crossed = JSON.parse(
      JSON.stringify(saved, (_key, value) =>
        value?.basis?.runId === saved.runId && value.basis.epoch === 1 && value.requestMeasurement
          ? foreign
          : value,
      ),
    );
    expect(receiptAt(crossed, 1)?.basis.runId).toBe(other.runId);
    const unavailable = { status: 'unavailable', reason: 'invalid-evidence' };
    expect(promptBreakdownAt(crossed, 1)).toEqual(unavailable);
    expect(promptBreakdownAt({ ...saved, runId: undefined }, 1)).toEqual(unavailable);
  });

  it('refuses a later receipt from the same run at the first call', async () => {
    const { saved } = await capture('Question');
    const later = receiptAt(saved, 2)!;
    const crossed = JSON.parse(
      JSON.stringify(saved, (_key, value) =>
        value?.basis?.runId === saved.runId && value.basis.epoch === 1 && value.requestMeasurement
          ? later
          : value,
      ),
    );
    expect(receiptAt(crossed, 1)?.basis.epoch).toBe(2);
    expect(promptBreakdownAt(crossed, 1)).toEqual({
      status: 'unavailable',
      reason: 'invalid-evidence',
    });
  });

  it('keeps even a same-sized preparation rewrite out of attributed content', async () => {
    const cacheStrategy: CacheStrategy = {
      name: 'rewrite',
      prepareRequest: async (request) => ({
        request: { ...request, systemPrompt: request.systemPrompt?.replace('PRIVATE', 'CHANGED') },
        markersApplied: [],
      }),
      readCacheMetrics: () => ({ kind: 'notApplicable', reason: 'fixture' }),
    };
    const { saved } = await capture('PRIVATE question', { cacheStrategy });
    expect(receiptAt(saved, 1)?.cache?.transform).toBe('rewritten');
    const result = promptBreakdownAt(saved, 1);
    if (result.status !== 'measured') throw Error(result.reason);
    expect(result.gaps).toEqual(['prepared-transform']);
    expect(Object.keys(result.components)).toEqual(['toolDefinitions']);
    expect(result.unassigned.jsonBytes + result.components.toolDefinitions!.jsonBytes).toBe(
      result.total.jsonBytes,
    );
  });
  it('retains the total when a recording lacks the message attribution witnesses', async () => {
    const { saved } = await capture('PRIVATE question');
    const archived = JSON.parse(
      JSON.stringify(saved, (key, value: unknown) => {
        if (
          key === 'messages' &&
          typeof value === 'object' &&
          value !== null &&
          'entries' in value &&
          'count' in value
        ) {
          return { count: value.count };
        }
        return value;
      }),
    );
    const result = promptBreakdownAt(archived, 2);
    const complete = promptBreakdownAt(saved, 2);
    if (result.status !== 'measured' || complete.status !== 'measured')
      throw Error('missing total');
    expect(result.gaps).toContain('message-provenance');
    expect(result.components.chat).toBeUndefined();
    expect(result.components.toolResults).toBeUndefined();
    expect(result.components.skills).toEqual(complete.components.skills);
    expect(result.total).toEqual(complete.total);
    expect(result.unassigned.jsonBytes).toBe(
      complete.unassigned.jsonBytes +
        complete.components.chat!.jsonBytes +
        complete.components.toolResults!.jsonBytes,
    );
  });
  it('reports the limit of older recordings without manufacturing zero bytes', async () => {
    const { saved } = await capture('PRIVATE question');
    const older = JSON.parse(
      JSON.stringify(saved, (key, value: unknown) =>
        key === 'requestMeasurement' ? undefined : value,
      ),
    );
    expect(receiptAt(older, 1)).toBeDefined();
    expect(promptBreakdownAt(older, 1)).toEqual({
      status: 'unavailable',
      reason: 'no-measurement',
    });
  });
  it('reports a missing call, a disabled receipt and a withheld recording', async () => {
    expect(promptBreakdownAt({}, 1)).toEqual({ status: 'unavailable', reason: 'no-call' });
    const missing = await capture('private', { recordReceipt: false });
    expect(promptBreakdownAt(missing.saved, 1)).toEqual({
      status: 'unavailable',
      reason: 'no-receipt',
    });
    const restricted = await capture('private', { redact: { keys: ['history'] } });
    expect(promptBreakdownAt(restricted.saved, 1)).toEqual({
      status: 'unavailable',
      reason: 'withheld',
    });
  });
});
