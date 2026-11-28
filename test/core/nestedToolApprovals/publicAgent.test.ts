import { fileURLToPath } from 'node:url';
import type { FlowchartCheckpoint } from 'footprintjs';
import { describe, expect, it } from 'vitest';
import { runInChildProcess } from '../../helpers/childProcess.js';
import { approvalQuestions, financeReceipt, vipResult, type FinanceCounters } from './finance.js';

type Variant = 'chart' | 'runbook' | 'mounted' | 'plain-agent';
type Result = {
  kind: 'paused' | 'done' | 'refused';
  question?: unknown;
  publicState?:
    | { kind: 'waiting'; question: string; requestId: string }
    | { kind: 'done'; output: unknown };
  recorded?: unknown[];
  snapshot?: unknown;
  error?: string;
  checkpoint?: FlowchartCheckpoint;
  providerCalls?: number;
  sawPrivateModelInput?: boolean;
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
  options: {
    nested?: boolean;
    original?: boolean;
    implementation?: string;
    captureRefusal?: boolean;
    policyName?: string;
    guide?: { currentRequestId?: string };
  } = {},
): Promise<Result> {
  const { stdout } = await runInChildProcess(
    worker,
    {
      AF_NESTED_APPROVAL_FIXTURE: JSON.stringify({
        variant,
        requireApprovals,
        checkpoint,
        answer,
        ...options,
      }),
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

type Offered = { reason: string; expects: { kind: string; requestId: string } };
function expectPrivate(result: Result): void {
  const served = JSON.stringify([
    result.question,
    result.recorded,
    result.toolRows,
    result.snapshot,
  ]);
  expect(served).not.toMatch(/PRIVATE_FINANCE_CHECKPOINT|RAW_APPROVAL|offline-finance-policy-v1/);
  expect(result.sawPrivateModelInput).toBe(false);
}
function offered(result: Result, reason: string): Offered {
  expectPrivate(result);
  expect(result.question).toEqual({
    reason,
    expects: { kind: 'nested-tool-approval', requestId: expect.any(String) },
  });
  return result.question as Offered;
}

describe.each(['chart', 'runbook'] as const)('opted-in %s', (variant) => {
  it.each([false, true])(
    'resumes two addressed approvals and settles only the final receipt (original %s)',
    async (original) => {
      const options = { nested: true, original };
      const start = await leg(variant, true, undefined, undefined, options);
      const first = offered(start, approvalQuestions[0]);
      expect(start.providerCalls).toBe(1);
      expect(start.afterResults).toEqual(['vip_lookup']);
      expect(start.settlements?.map(({ errored }) => errored)).toEqual([false]);
      expect(start.counts).toEqual({ ...initialCounts, gateEntries: 1 });
      const firstCheckpoint = checkpointOf(start);
      expect(JSON.stringify(firstCheckpoint)).toContain('PRIVATE_FINANCE_CHECKPOINT');
      const next = await leg(
        variant,
        true,
        firstCheckpoint,
        {
          requestId: first.expects.requestId,
          answer: { approved: true, token: 'FIRST_RAW_APPROVAL' },
        },
        options,
      );
      const second = offered(next, approvalQuestions[1]);
      expect(second.expects.requestId).not.toBe(first.expects.requestId);
      expect(next.providerCalls).toBe(0);
      expect(next.afterResults).toEqual([]);
      expect(next.settlements).toEqual([]);
      expect(next.counts).toEqual({
        lookup: 0,
        orderRead: 0,
        gateEntries: 1,
        answers: 1,
        effects: 0,
      });
      const done = await leg(
        variant,
        true,
        checkpointOf(next),
        {
          requestId: second.expects.requestId,
          answer: { approved: true, token: 'SECOND_RAW_APPROVAL' },
        },
        options,
      );
      expect(new Set([start.pid, next.pid, done.pid]).size).toBe(3);
      expect(done.kind).toBe('done');
      expect(done.providerCalls).toBe(1);
      expect(done.afterResults).toEqual(['finance']);
      expect(done.settlements?.map(({ errored }) => errored)).toEqual([false]);
      expect(done.counts).toEqual({
        lookup: 0,
        orderRead: 0,
        gateEntries: 0,
        answers: 1,
        effects: 1,
      });
      expectSlotOrder(done);
      expect(done.toolRows?.[1]?.content).toContain(financeReceipt);
      if (variant === 'runbook')
        expect(done.toolRows?.[1]?.content).toContain('"walk_segment":"post-resume"');
      expect(done.toolRows?.[1]?.content.startsWith('served:')).toBe(!original);
      expectPrivate(done);
    },
  );
});

it('refuses stale, missing and changed registrations without entering Finance or calling the model', async () => {
  const options = { nested: true, captureRefusal: true };
  const start = await leg('runbook', true, undefined, undefined, { nested: true });
  const first = offered(start, approvalQuestions[0]);
  const next = await leg(
    'runbook',
    true,
    checkpointOf(start),
    { requestId: first.expects.requestId, answer: { approved: true } },
    { nested: true },
  );
  const second = offered(next, approvalQuestions[1]);
  const nextCheckpoint = checkpointOf(next);
  const reply = { requestId: second.expects.requestId, answer: { approved: true } };
  const damaged = structuredClone(nextCheckpoint);
  const frame = damaged.subflowPath.at(-1);
  const state = frame === undefined ? damaged.sharedState : damaged.subflowStates?.[frame];
  expect(state?.pausedNestedTool).toBeDefined();
  delete (state as Record<string, unknown>).pausedNestedTool;

  for (const refused of [
    await leg(
      'runbook',
      true,
      nextCheckpoint,
      { ...reply, requestId: first.expects.requestId },
      options,
    ),
    await leg('runbook', true, nextCheckpoint, reply, {
      ...options,
      implementation: 'different-policy-v2',
    }),
    await leg('runbook', true, nextCheckpoint, reply, { ...options, nested: false }),
    await leg('runbook', true, nextCheckpoint, reply, { ...options, policyName: 'updated policy' }),
    await leg('runbook', true, damaged, reply, options),
  ]) {
    expect(refused.kind).toBe('refused');
    expect(refused.error).toMatch(/unavailable|plain data object/);
    expect(refused.providerCalls).toBe(0);
    expect(refused.counts).toEqual({
      lookup: 0,
      orderRead: 0,
      gateEntries: 0,
      answers: 0,
      effects: 0,
    });
    expect(refused.afterResults).toEqual([]);
  }

  const denied = await leg(
    'runbook',
    true,
    nextCheckpoint,
    {
      ...reply,
      answer: { approved: false, token: 'DENIED_RAW_APPROVAL' },
    },
    { nested: true },
  );
  expect(denied.kind).toBe('done');
  expect(denied.counts.effects).toBe(0);
  expect(denied.afterResults).toEqual(['finance']);
  expectSlotOrder(denied);
  expect(denied.toolRows?.[1]?.content).not.toContain(financeReceipt);
  expect(JSON.stringify([denied.recorded, denied.snapshot, denied.toolRows])).not.toContain(
    'DENIED_RAW_APPROVAL',
  );
});

it('runs the guide on fresh Agents, replaces the question, and declines with no refund', async () => {
  const start = await leg('runbook', true, undefined, undefined, { nested: true, guide: {} });
  const first = start.publicState;
  expect(first).toEqual({
    kind: 'waiting',
    question: approvalQuestions[0],
    requestId: expect.any(String),
  });
  if (first?.kind !== 'waiting') throw new Error('Expected the first Finance question.');
  const next = await leg(
    'runbook',
    true,
    checkpointOf(start),
    { requestId: first.requestId, answer: { approved: true } },
    { nested: true, guide: { currentRequestId: first.requestId } },
  );
  const second = next.publicState;
  expect(second).toEqual({
    kind: 'waiting',
    question: approvalQuestions[1],
    requestId: expect.any(String),
  });
  if (second?.kind !== 'waiting') throw new Error('Expected the second Finance question.');
  expect(second.requestId).not.toBe(first.requestId);
  expect(next.afterResults).toEqual([]);
  const denied = await leg(
    'runbook',
    true,
    checkpointOf(next),
    { requestId: second.requestId, answer: { approved: false } },
    { nested: true, guide: { currentRequestId: second.requestId } },
  );
  expect(new Set([start.pid, next.pid, denied.pid]).size).toBe(3);
  expect(denied.publicState?.kind).toBe('done');
  expect(denied.checkpoint).toBeUndefined();
  expect(denied.counts.effects).toBe(0);
  expect(denied.afterResults).toEqual(['finance']);
  expectSlotOrder(denied);
  expect(denied.toolRows?.[1]?.content).not.toContain(financeReceipt);
  for (const result of [start, next, denied]) expectPrivate(result);
});

if (process.env.AF_TEST_ENGINE_PEER_FLOOR === '1') {
  it.each(['chart', 'runbook'] as const)(
    'refuses opted-in %s before entering the child on the engine peer floor',
    async (variant) => {
      const result = await leg(variant, true, undefined, undefined, { nested: true });
      expect(result.kind).toBe('done');
      expect(result.checkpoint).toBeUndefined();
      expect(result.counts).toEqual({
        lookup: 1,
        orderRead: 0,
        gateEntries: 0,
        answers: 0,
        effects: 0,
      });
      expectSlotOrder(result);
      expect(result.toolRows?.[1]?.content).toContain('The nested tool approval is unavailable.');
      expect(result.toolRows?.[1]?.content).not.toMatch(
        /ERR_PACKAGE_PATH_NOT_EXPORTED|node_modules/,
      );
    },
  );
}
