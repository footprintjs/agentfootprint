import { describe, it, expect } from 'vitest';
import { Agent, defineTool } from '../../../../src/index.js';
import { mock } from '../../../../src/providers.js';
import { revision, run } from './run.js';

const count = { key: 'count', tool: 'inventory', subject: 'A1', unit: 'items', scope: 'current' };
const queue = { ...count, key: 'queue' };
const receipt = {
  revision,
  tool: 'inventory',
  occurrence: 'same-id',
  values: {
    count: { subject: 'A1', unit: 'items', scope: 'current', value: 7509, snapshot: 'west' },
    queue: { subject: 'A1', unit: 'items', scope: 'current', value: 3284, snapshot: 'east' },
  },
};
const answer = { count: 7509, queue: 3284 };
const setup = { fields: [count, queue], receipts: [receipt], answer };

async function prior() {
  const agent = Agent.create({
    model: 'mock',
    provider: mock({
      replies: [
        { toolCalls: [{ name: 'inventory', id: receipt.occurrence, args: {} }] },
        '{"count":7201}',
      ],
    }),
  })
    .tool(
      defineTool({
        name: 'inventory',
        description: 'Read inventory.',
        inputSchema: { type: 'object', properties: {} },
        execute: () => ({ count: 7201 }),
      }),
    )
    .build();
  try {
    await agent.run('How many items?');
    return JSON.parse(JSON.stringify(agent.checkpoint()));
  } finally {
    await agent.shutdown();
  }
}

describe('independent obligations across turns', () => {
  it('keeps a mixed answer out even beside the whole-answer advisory', async () => {
    const result = await run({
      ...setup,
      answer: { count: 7201, queue: 3284 },
      continueFrom: await prior(),
      advisory: true,
    });
    expect(result.delivered).toBe(false);
    expect(result.report.requestedFacts?.items).toMatchObject([
      { field: 'count', status: 'contradiction' },
      { field: 'queue', status: 'supported' },
    ]);
    expect(result.read).toHaveBeenCalledTimes(1);
  });
  it('compares both fresh values despite a reused ID and unrelated snapshots', async () => {
    const result = await run({ ...setup, continueFrom: await prior() });
    expect(result.delivered).toBe(true);
    expect(result.report.requestedFacts?.status).toBe('covered');
    expect(result.read).toHaveBeenCalledTimes(1);
  });
  it('cannot reuse the previous grant even if call IDs, subject and values coincide', async () => {
    const result = await run({ ...setup, receipts: [{ ...receipt, revision: 'turn-1' }] });
    expect(result.delivered).toBe(false);
    expect(result.report.requestedFacts?.items[0].status).toBe('unverified');
  });
  it('does not ask the reader for a masked occurrence', async () => {
    const result = await run({ ...setup, receipts: [{ ...receipt, occurrence: 'REDACTED' }] });
    expect(result.delivered).toBe(false);
    expect(result.read).not.toHaveBeenCalled();
  });
  it('requires a refreshed source for current values', async () => {
    const result = await run({ ...setup, calls: [], continueFrom: await prior() });
    expect(result.read).not.toHaveBeenCalled();
    expect(result.delivered).toBe(false);
    expect(result.report.requestedFacts?.items[0]).toMatchObject({
      lookup: 'no-lookup',
      status: 'unverified',
    });
  });
  it('admits explicit tool-free recall from an authorized prior occurrence', async () => {
    const old = {
      ...receipt,
      occurrence: 'turn-1/call-1',
      values: { count: { ...receipt.values.count, value: 7201, scope: 'yesterday' } },
    };
    const result = await run({
      fields: [{ ...count, scope: 'yesterday', historicalOccurrence: old.occurrence }],
      receipts: [old],
      calls: [],
      answer: { count: 7201 },
      continueFrom: await prior(),
    });
    expect(result.delivered).toBe(true);
    expect(result.report.checks).toContainEqual(
      expect.objectContaining({ reason: 'matches-history' }),
    );
  });
  it('keeps each value on the declared column', async () => {
    const result = await run({ ...setup, answer: { count: 3284, queue: 7509 } });
    expect(result.delivered).toBe(false);
    expect(result.report.requestedFacts?.items.map((i) => i.status)).toEqual([
      'contradiction',
      'contradiction',
    ]);
  });
  it('refuses the same number from another subject', async () => {
    const result = await run({ ...setup, fields: [{ ...count, subject: 'B2' }, queue] });
    expect(result.delivered).toBe(false);
    expect(result.report.requestedFacts?.items.map((i) => i.status)).toEqual([
      'unverified',
      'supported',
    ]);
  });
  it('requires the shared snapshot when declared', async () => {
    const result = await run({
      ...setup,
      fields: setup.fields.map((field) => ({ ...field, snapshot: 'west' })),
    });
    expect(result.delivered).toBe(false);
    expect(result.report.requestedFacts?.items.map((i) => i.status)).toEqual([
      'supported',
      'unverified',
    ]);
  });
});
