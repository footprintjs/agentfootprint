import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { prepareChildProcess } from '../helpers/childProcess.js';

const worker = fileURLToPath(new URL('./durableApproval/worker.ts', import.meta.url));
let compiled: Awaited<ReturnType<typeof prepareChildProcess>>;
const directories: string[] = [];
type Result = {
  proof?: { status: string; runId: string; stage: string };
  resolved?: boolean;
  waiting?: boolean;
  requestId?: string;
  sends: number;
  applied: number;
  pid: number;
  output?: string;
  code?: string;
  httpStatus?: number;
  error?: string;
  modelValues?: string[];
  modelCalls?: number;
  counts?: { lookup: number; answers: number; effects: number };
  nativePayloads?: unknown[];
  authorizations?: string[];
  prepared?: boolean;
  receiptId?: string;
  acceptedReceiptId?: string | null;
};
type Variant = 'chart' | 'runbook' | 'ordinary';
type Step = {
  history?: boolean;
  later?: boolean;
  denyHistory?:
    | 'recording'
    | 'service'
    | 'expire'
    | 'conflict'
    | 'unresolved'
    | 'late'
    | 'outage'
    | 'index'
    | 'changed'
    | 'wrongKind'
    | 'wrongDigest'
    | 'tamper'
    | 'firstGet'
    | 'lastGet';
  change?: 'runId' | 'stage' | 'recordingRef' | 'tenant' | 'conversationId' | 'sessionId';

  op?: 'history' | 'prepare-recovery' | 'apply-pending' | 'inspect';
  answer?: string;
  approved?: boolean;
  foreign?: boolean;
  effectRevision?: string;
  phase?: 'claim' | 'dispatch' | 'serve' | 'reply';
  authOutage?: boolean;
  http?: boolean;
  sealFailure?: boolean;
  mode?: 'crash' | 'pending';
  barrier?: 'a' | 'b';
};
beforeAll(async () => {
  compiled = await prepareChildProcess(worker);
});
afterAll(async () => {
  compiled?.dispose();
  await Promise.all(directories.map((dir) => rm(dir, { recursive: true, force: true })));
});
async function fixture(variant: Variant, http = false) {
  const dir = await mkdtemp(join(tmpdir(), 'af-durable-test-'));
  directories.push(dir);
  const db = new DatabaseSync(join(dir, 'effect.sqlite'));
  try {
    db.exec(
      'CREATE TABLE attempts(effectKey TEXT); CREATE TABLE receipts(effectKey TEXT PRIMARY KEY, receiptId TEXT)',
    );
  } finally {
    db.close();
  }
  const input = (step: Step) => ({
    AF_DURABLE_APPROVAL_FIXTURE: JSON.stringify({ dir, variant, http, ...step }),
  });
  const parse = (stdout: string) => JSON.parse(stdout.trim().split('\n').at(-1)!) as Result;
  const timeout = { timeoutMs: 15000 };
  const run = (step: Step = {}) => parse(compiled.run(input(step), timeout).stdout);
  const launch = async (step: Step) =>
    parse((await compiled.runAsync(input(step), timeout)).stdout);
  return { run, launch };
}
async function secondGate(variant: Exclude<Variant, 'ordinary'>, http = false) {
  const f = await fixture(variant, http);
  const first = f.run();
  expect(first).toMatchObject({ waiting: true, sends: 0, counts: { lookup: 1 } });
  expect(first.requestId).toBeTruthy();
  const second = f.run({ answer: first.requestId, approved: true });
  expect(second).toMatchObject({ waiting: true, sends: 0, counts: { lookup: 0, answers: 1 } });
  expect(second.requestId).toBeTruthy();
  expect(second.requestId).not.toBe(first.requestId);
  return {
    ...f,
    first,
    second,
    answer: (step: Step = {}) => f.run({ answer: second.requestId, approved: true, ...step }),
  };
}
function crashResume(f: Awaited<ReturnType<typeof secondGate>>, mode: 'crash' | 'pending') {
  expect(() => f.answer({ mode })).toThrow('child process failed');
  expect(f.run({ op: 'prepare-recovery', answer: f.second.requestId }).prepared).toBe(true);
}
describe.each(['chart', 'runbook'] as const)('durable %s approval', (variant) => {
  it('reads only the original accepted leg after restart and checks both current grants', async () => {
    const f = await secondGate(variant);
    const result = f.answer({ history: true });
    expect(result).toMatchObject({ sends: 1, applied: 1 });
    const reopen = (options: Step = {}) => f.run({ history: true, op: 'history', ...options });
    f.run({ later: true });
    const first = reopen();
    expect(first.proof).toEqual({
      status: 'accepted',
      runId: expect.any(String),
      stage: expect.stringContaining('tool-calls'),
    });
    expect(f.run({}).error).toBeTruthy();
    for (const change of [
      'runId',
      'stage',
      'recordingRef',
      'tenant',
      'conversationId',
      'sessionId',
    ] as const)
      expect(reopen({ change })).toEqual({ sends: 1, applied: 1, resolved: false });
    for (const step of [
      { foreign: true },
      { effectRevision: 'different' },
      { phase: 'serve' },
    ] as const)
      expect(reopen(step)).toEqual({ sends: 1, applied: 1, resolved: false });
    for (const denyHistory of [
      'recording',
      'service',
      'outage',
      'conflict',
      'unresolved',
      'late',
      'changed',
      'wrongKind',
      'wrongDigest',
      'firstGet',
      'lastGet',
    ] as const)
      expect(reopen({ denyHistory })).toEqual({
        sends: 1,
        applied: 1,
        resolved: ['late', 'conflict', 'unresolved', 'lastGet'].includes(denyHistory),
      });
    expect(reopen()).toEqual(first);
    expect(reopen({ denyHistory: 'expire' })).toEqual({ sends: 1, applied: 1, resolved: false });
  }, 60000);
  it('reconciles an accepted service receipt into one saved proof without replaying the send', async () => {
    const f = await secondGate(variant);
    crashResume(f, 'crash');
    f.answer({ history: true });
    expect(f.run({ op: 'history', history: true })).toMatchObject({
      sends: 1,
      applied: 1,
      proof: { status: 'accepted' },
    });
    expect(f.run({ op: 'history', history: true, denyHistory: 'tamper' })).toEqual({
      sends: 1,
      applied: 1,
      resolved: false,
    });
  }, 20000);
  it('withholds an acceptance when filing authority was revoked', async () => {
    const f = await secondGate(variant);
    f.answer({ history: true, denyHistory: 'service' });
    expect(f.run({ op: 'history', history: true })).toEqual({
      sends: 1,
      applied: 1,
      resolved: false,
    });
  }, 15000);
  it('declines a multi-part index without an immutable whole recording', async () => {
    const f = await secondGate(variant);
    expect(f.answer({ history: true, denyHistory: 'index' })).toMatchObject({
      sends: 1,
      applied: 1,
    });
    // No witness can be filed before the whole recording is available.
    expect(f.run({ op: 'inspect' }).acceptedReceiptId).toBeTruthy();
    expect(f.run({ op: 'history', history: true })).toEqual({
      sends: 1,
      applied: 1,
      resolved: false,
    });
  }, 15000);
  it('admits only one of two workers answering the same approval', async () => {
    const f = await secondGate(variant);
    const pair = await Promise.all(
      (['a', 'b'] as const).map((barrier) =>
        f.launch({
          answer: f.second.requestId,
          approved: true,
          barrier,
        }),
      ),
    );
    expect(pair[0]?.pid).not.toBe(pair[1]?.pid);
    const winner = pair.filter((x) => x.output?.startsWith('Receipt '));
    const loser = pair.filter((x) => x.code === 'ERR_RESUME_DECISION');
    expect(winner).toHaveLength(1);
    expect(loser).toHaveLength(1);
    expect(winner[0]).toMatchObject({ sends: 1, applied: 1, counts: { lookup: 0, answers: 1 } });
    expect(loser[0]).toMatchObject({ modelCalls: 0, counts: { answers: 0 } });
    const settled = f.run({ op: 'inspect' });
    expect(settled).toMatchObject({ sends: 1, applied: 1 });
    expect(settled.acceptedReceiptId).toBeTruthy();
    expect(settled.acceptedReceiptId).toBe(settled.receiptId);
  });
  it('refuses wrong owner and stale address, then admits one denial', async () => {
    const f = await secondGate(variant);
    const foreign = f.answer({ foreign: true });
    const stale = f.answer({ answer: f.first.requestId });
    const changed = f.answer({ effectRevision: 'local-finance-refund-v2' });
    for (const response of [foreign, stale, changed])
      expect(response).toMatchObject({
        sends: 0,
        applied: 0,
        modelCalls: 0,
        counts: { answers: 0 },
      });
    expect(f.answer({ approved: false })).toMatchObject({
      output: 'Scripted host turn finished',
      sends: 0,
      applied: 0,
      counts: { lookup: 0, answers: 1 },
    });
  });
  it('recovers the service-issued receipt after process exit without another dispatch', async () => {
    const f = await secondGate(variant);
    crashResume(f, 'crash');
    expect(f.answer({ sealFailure: true })).toMatchObject({
      code: 'ERR_REQUEST_NOT_SEALED',
      sends: 1,
      applied: 1,
      modelCalls: 0,
      counts: { answers: 0 },
    });
    const state = f.run({ op: 'inspect' });
    expect(state).toMatchObject({ sends: 1, applied: 1, acceptedReceiptId: null });
    expect(state.receiptId).toBeTruthy();
    const recovered = f.answer();
    const expected = 'Receipt ' + state.receiptId;
    expect(recovered).toMatchObject({
      output: expected,
      sends: 1,
      applied: 1,
      counts: { lookup: 0, answers: 1 },
    });
    expect(recovered.modelValues?.[0]).toContain(expected);
    expect(recovered.authorizations).not.toContain('dispatch:allow');
    expect(JSON.stringify(recovered.nativePayloads)).not.toContain(expected);
    expect(f.run({ op: 'inspect' }).acceptedReceiptId).toBe(state.receiptId);
  }, 15000);
  it('leaves an unresolved send pending without retry, then reconciles the original receipt', async () => {
    const f = await secondGate(variant);
    crashResume(f, 'pending');
    expect(f.answer()).toMatchObject({
      code: 'ERR_RESUME_DECISION',
      error: 'The effect is pending reconciliation.',
      sends: 1,
      applied: 0,
      counts: { answers: 0 },
      modelCalls: 0,
    });
    expect(f.run({ op: 'apply-pending' })).toMatchObject({ sends: 1, applied: 1 });
    expect(f.answer()).toMatchObject({
      output: expect.stringMatching(/^Receipt /),
      sends: 1,
      applied: 1,
    });
  }, 15000);
  it('keeps a known-unsent approval retryable after rejection by the request sealer', async () => {
    const f = await secondGate(variant);
    expect(f.answer({ sealFailure: true })).toMatchObject({
      code: 'ERR_REQUEST_NOT_SEALED',
      sends: 0,
      applied: 0,
      modelCalls: 0,
      counts: { answers: 0 },
    });
    expect(f.run({ op: 'prepare-recovery', answer: f.second.requestId }).prepared).toBe(false);
    expect(f.answer()).toMatchObject({
      output: expect.stringMatching(/^Receipt /),
      sends: 1,
      applied: 1,
      counts: { answers: 1 },
    });
  }, 15000);
  it.each([false, true])(
    'keeps authorization outages private (HTTP = %s)',
    async (http) => {
      const before = await secondGate(variant, http);
      const refused = before.answer({ phase: 'claim', authOutage: true, sealFailure: true });
      expect(refused).toMatchObject({
        sends: 0,
        applied: 0,
        modelCalls: 0,
        code: 'ERR_RESUME_DECISION',
        error: 'Approval authorization is temporarily unavailable.',
      });
      if (http) expect(refused.httpStatus).toBe(409);
      const dispatch = before.answer({ phase: 'dispatch', authOutage: true });
      expect(dispatch).toMatchObject({ sends: 0, applied: 0 });
      expect(dispatch.authorizations).toEqual(['claim:allow', 'dispatch:refuse']);

      const beforeProjection = await secondGate(variant, http);
      const hidden = beforeProjection.answer({ phase: 'serve', authOutage: true });
      expect(hidden.output).toBe('Approval authorization is temporarily unavailable.');
      expect(hidden.modelValues?.[0]).toContain(
        'Approval authorization is temporarily unavailable.',
      );
      const beforeReply = await secondGate(variant, http);
      const withheld = beforeReply.answer({ phase: 'reply', authOutage: true });
      expect(withheld.output).toBe('Approval authorization is temporarily unavailable.');
      expect(withheld.modelValues?.[0]).toMatch(/Receipt /);
      if (http) expect(withheld.httpStatus).toBe(200);
      for (const result of [refused, dispatch, hidden, withheld]) {
        expect(JSON.stringify(result)).not.toContain('PRIVATE_AUTH_PROVIDER_SENTINEL');
      }
    },
    15000,
  );
  it('checks dispatch and both model and reply serving independently', async () => {
    const before = await secondGate(variant);
    const refused = before.answer({ phase: 'dispatch' });
    expect(refused).toMatchObject({ sends: 0, applied: 0, counts: { answers: 1 } });
    expect(refused.authorizations).toEqual(['claim:allow', 'dispatch:refuse']);

    const hidden = await secondGate(variant);
    const result = hidden.answer({ phase: 'serve' });
    expect(result).toMatchObject({
      sends: 1,
      applied: 1,
      output: 'The approval result is unavailable.',
    });
    expect(result.modelValues?.[0]).toContain('The approval result is unavailable.');
    expect(result.authorizations).toEqual([
      'claim:allow',
      'dispatch:allow',
      'serve:refuse',
      'serve:refuse',
    ]);

    const after = await secondGate(variant);
    const withheld = after.answer({ phase: 'reply' });
    expect(withheld).toMatchObject({
      sends: 1,
      applied: 1,
      output: 'The approval result is unavailable.',
    });
    expect(withheld.modelValues?.[0]).toMatch(/Receipt /);
    expect(withheld.authorizations).toEqual([
      'claim:allow',
      'dispatch:allow',
      'serve:allow',
      'serve:refuse',
    ]);
  }, 15000);
});
it('keeps the ordinary answer path independent of the durable effect service', async () => {
  const f = await fixture('ordinary');
  expect(f.run().waiting).toBe(true);
  const answer = f.run({ answer: 'ordinary' });
  expect(answer).toMatchObject({
    output: 'Scripted host turn finished',
    sends: 0,
    applied: 0,
    counts: { lookup: 0 },
  });
  expect(answer.modelValues?.[0]).toContain('ordinary-reply');
  expect(answer.authorizations).toEqual([]);
});
