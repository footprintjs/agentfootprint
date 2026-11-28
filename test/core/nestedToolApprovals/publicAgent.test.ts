import { fileURLToPath } from 'node:url';
import type { FlowchartCheckpoint } from 'footprintjs';
import { describe, expect, it } from 'vitest';
import { runInChildProcess } from '../../helpers/childProcess.js';
import { approvalQuestions, financeReceipt, vipResult, type FinanceCounters } from './finance.js';

type Variant = 'chart' | 'runbook' | 'mounted' | 'plain-agent';
type Result = {
  kind: 'paused' | 'done';
  question?: unknown;
  checkpoint?: FlowchartCheckpoint;
  providerCalls?: number;
  toolRows?: Array<{ id: string; content: string }>;
  afterResults?: string[];
  settlements?: Array<{ id: string; errored: boolean }>;
  counts: FinanceCounters;
  pid: number;
  output?: string;
  vip?: string;
  receipt?: string;
};

const worker = fileURLToPath(new URL('./worker.ts', import.meta.url));
const initialCounts = { lookup: 1, orderRead: 1, gateEntries: 0, answers: 0, effects: 0 };
const slotIds = ['vip-slot', 'finance-slot'];

async function leg(
  variant: Variant,
  requireApprovals: boolean,
  checkpoint?: FlowchartCheckpoint,
  answer?: unknown,
): Promise<Result> {
  const { stdout } = await runInChildProcess(
    worker,
    {
      AF_NESTED_APPROVAL_FIXTURE: JSON.stringify({ variant, requireApprovals, checkpoint, answer }),
    },
    { timeoutMs: 10_000 },
  );
  return JSON.parse(stdout) as Result;
}

function checkpointOf(result: Result): FlowchartCheckpoint {
  expect(result.kind).toBe('paused');
  if (result.checkpoint === undefined) throw new Error('Expected an outer checkpoint');
  return result.checkpoint;
}

function expectSlotOrder(result: Result): void {
  expect(result.toolRows?.map(({ id }) => id)).toEqual(slotIds);
  expect(result.toolRows?.[0]?.content).toBe(vipResult);
}

describe.each(['chart', 'runbook'] as const)(
  'public Agent with an ordinary %s wrapper',
  (variant) => {
    it('keeps serial slot order and exposes the middleware-served terminal receipt', async () => {
      const result = await leg(variant, false);
      expect(result.kind).toBe('done');
      expect(result.providerCalls).toBe(2);
      expect(result.counts).toEqual({ ...initialCounts, effects: 1 });
      expectSlotOrder(result);
      expect(result.toolRows?.[1]?.content).toMatch(/^served:/);
      expect(result.toolRows?.[1]?.content).toContain(financeReceipt);
      expect(result.afterResults).toEqual(['vip_lookup', 'finance']);
      expect(result.settlements).toEqual(slotIds.map((id) => ({ id, errored: false })));
    });

    it('still sends an ordinary tool error for a waiting Finance chart', async () => {
      const result = await leg(variant, true);
      expect(result.kind).toBe('done');
      expect(result.checkpoint).toBeUndefined();
      expect(result.providerCalls).toBe(2);
      expect(result.counts).toEqual({ ...initialCounts, gateEntries: 1 });
      expectSlotOrder(result);
      const modelValue = result.toolRows?.[1]?.content;
      expect(modelValue).toMatch(/(?:inner chart|inner flowchart) paused/);
      expect(modelValue).not.toContain(approvalQuestions[0]);
      expect(modelValue).not.toContain(financeReceipt);
      expect(result.afterResults).toEqual(['vip_lookup', 'finance']);
      expect(result.settlements).toEqual([
        { id: slotIds[0], errored: false },
        { id: slotIds[1], errored: true },
      ]);
    });
  },
);

it('resumes a public Agent flat checkpoint in a new process without rerunning VIP', async () => {
  const paused = await leg('plain-agent', true);
  expect(paused.providerCalls).toBe(1);
  expect(paused.afterResults).toEqual(['vip_lookup']);
  expect(paused.counts.lookup).toBe(1);
  const resumed = await leg('plain-agent', true, checkpointOf(paused), 'ordinary reply value');
  expect(resumed.pid).not.toBe(paused.pid);
  expect(resumed.kind).toBe('done');
  expect(resumed.providerCalls).toBe(1);
  expect(resumed.counts.lookup).toBe(0);
  expectSlotOrder(resumed);
  expect(resumed.toolRows?.[1]?.content).toBe('ordinary reply value');
  expect(resumed.afterResults).toEqual(['finance']);
});

it.each([true, false])(
  'keeps both mounted Finance questions across process boundaries (second approval %s)',
  async (lastApproval) => {
    const start = await leg('mounted', true);
    expect(start.question).toEqual({ question: approvalQuestions[0] });
    expect(start.counts).toEqual({ ...initialCounts, gateEntries: 1 });

    const continued = await leg('mounted', true, checkpointOf(start), {
      approved: true,
      note: 'first-private-input',
    });
    expect(continued.question).toEqual({ question: approvalQuestions[1] });
    expect(continued.counts).toEqual({
      ...initialCounts,
      lookup: 0,
      orderRead: 0,
      gateEntries: 1,
      answers: 1,
    });

    const done = await leg('mounted', true, checkpointOf(continued), {
      approved: lastApproval,
      note: 'second-private-input',
    });
    expect(new Set([start.pid, continued.pid, done.pid]).size).toBe(3);
    expect(done.kind).toBe('done');
    expect(done.counts).toEqual({
      ...initialCounts,
      lookup: 0,
      orderRead: 0,
      answers: 1,
      effects: lastApproval ? 1 : 0,
    });
    expect(done.vip).toBe(vipResult);
    expect(done.receipt).toBe(lastApproval ? financeReceipt : undefined);
  },
);
