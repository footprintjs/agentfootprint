import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { Agent, askHuman, defineTool, fileArtifacts } from '../../../src/index.js';
import { mock } from '../../../src/llm-providers.js';
import {
  nodeHost,
  sqliteApprovalSessions,
  standingAgent,
  type DurableApprovalReceipt,
  type NodeHostHandle,
} from '../../../src/hosting/index.js';
import { inProcessHost, type DeliveredReply } from '../testHost.js';
import { ALICE, BOB, verifier } from '../turnArtifactsHarness.js';
import { financeChart, lookupVip } from '../../core/nestedToolApprovals/finance.js';
import { registerFinance } from '../../core/nestedToolApprovals/financeGuide.js';

type Input = {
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
  dir: string;
  variant: 'chart' | 'runbook' | 'ordinary';
  op?: 'history' | 'prepare-recovery' | 'inspect' | 'apply-pending';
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
const input = JSON.parse(process.env.AF_DURABLE_APPROVAL_FIXTURE!) as Input;
const id = input.later ? 'later-session' : 'finance-session';
const effectDb = new DatabaseSync(join(input.dir, 'effect.sqlite'));
effectDb.exec('PRAGMA busy_timeout=5000');
const effectCounts = () => ({
  sends: (effectDb.prepare('SELECT count(*) AS n FROM attempts').get() as { n: number }).n,
  applied: (effectDb.prepare('SELECT count(*) AS n FROM receipts').get() as { n: number }).n,
});
const secret = 'PRIVATE_SERVICE_RECEIPT_SENTINEL';
function receiptFor(key: string): DurableApprovalReceipt | undefined {
  const row = effectDb.prepare('SELECT receiptId FROM receipts WHERE effectKey=?').get(key) as
    | { receiptId: string }
    | undefined;
  return row && { effectKey: key, receiptId: row.receiptId, data: { private: secret } };
}
function apply(key: string): DurableApprovalReceipt {
  effectDb.prepare('INSERT INTO receipts VALUES (?,?)').run(key, randomUUID());
  return receiptFor(key)!;
}
let serves = 0;
const authorizations: string[] = [];
const archive = fileArtifacts({ directory: join(input.dir, 'archive') });
const handle = join(input.dir, 'saved.json');
let resolved = false;
let revoked = false;
const store = sqliteApprovalSessions({
  ...(input.history && {
    history: {
      store: {
        async get(scope, ref) {
          const value = await archive.get(scope, ref);
          if (!value) return null;
          if (input.denyHistory === (resolved ? 'lastGet' : 'firstGet')) revoked = true;
          if (input.denyHistory === 'wrongKind')
            return { ...value, meta: { ...value.meta, kind: 'recording/run-index' } };
          if (input.denyHistory === 'wrongDigest')
            return { ...value, meta: { ...value.meta, digest: 'sha-256:' + '5'.repeat(64) } };
          if (input.denyHistory === 'changed')
            return { ...value, data: 'Z' + String(value.data).slice(1) };
          return value;
        },
      },
      recording(address) {
        if (input.denyHistory === 'outage') throw new Error(secret);
        if (!input.op) writeFileSync(handle, JSON.stringify(address));
        return input.denyHistory !== 'recording' && !(input.denyHistory === 'late' && resolved);
      },
      historicalService: () => input.denyHistory !== 'service',
    },
  }),
  file: join(input.dir, 'host.sqlite'),
  async authorize({ phase, userId }) {
    if (phase === 'claim' && input.barrier) {
      writeFileSync(join(input.dir, 'ready-' + input.barrier), 'ready');
      const until = Date.now() + 12000;
      while (!(existsSync(join(input.dir, 'ready-a')) && existsSync(join(input.dir, 'ready-b')))) {
        assert.ok(Date.now() < until, 'second worker did not reach admission');
        await delay(10);
      }
    }
    const denied =
      phase === 'serve'
        ? input.phase === 'serve' || (++serves === 2 && input.phase === 'reply')
        : phase === input.phase;
    authorizations.push(phase + ':' + (denied ? 'refuse' : 'allow'));
    if (denied && input.authOutage) throw new Error('PRIVATE_AUTH_PROVIDER_SENTINEL');
    return userId === 'alice' && !denied && !revoked;
  },
  effect: {
    revision: input.effectRevision ?? 'local-finance-refund-v1',
    async dispatch(key) {
      effectDb.prepare('INSERT INTO attempts VALUES (?)').run(key);
      if (input.mode === 'pending') process.exit(73);
      const receipt = apply(key);
      if (input.mode === 'crash') process.exit(73);
      return receipt;
    },
    async lookup(key) {
      resolved = true;
      if (input.denyHistory === 'conflict') return { effectKey: key, receiptId: 'other' };
      if (input.denyHistory === 'unresolved') return;
      return receiptFor(key);
    },
    project: ({ receiptId }) => 'Receipt ' + receiptId,
  },
});
const counts = { lookup: 0, orderRead: 0, gateEntries: 0, answers: 0, effects: 0 };
async function run() {
  if (input.op === 'history') {
    if (!existsSync(handle)) return { ...effectCounts(), resolved: false };
    const address = JSON.parse(readFileSync(handle, 'utf8'));
    if (input.denyHistory === 'tamper') {
      const host = new DatabaseSync(join(input.dir, 'host.sqlite'));
      try {
        host
          .prepare(
            "UPDATE durable_approval_sessions_v1 SET history=json_set(history,'$.gateHash',?) WHERE sessionId=?",
          )
          .run('0'.repeat(64), id);
      } finally {
        host.close();
      }
    }
    if (input.foreign) address.userId = 'bob';
    if (input.change) address[input.change] = 'wrong';
    if (input.denyHistory === 'expire')
      await archive.delete(
        { principal: 'alice', conversationId: address.conversationId },
        address.recordingRef,
      );
    const proof = await store.readApproval?.(address);
    return { ...effectCounts(), proof, resolved };
  }
  if (input.op === 'prepare-recovery')
    return { prepared: store.prepareRecovery(id, input.answer!) };
  if (input.op === 'apply-pending') {
    const row = effectDb.prepare('SELECT effectKey FROM attempts').get() as { effectKey: string };
    apply(row.effectKey);
    return effectCounts();
  }
  if (input.op === 'inspect') {
    const receipt = effectDb.prepare('SELECT receiptId FROM receipts').get() as
      | { receiptId: string }
      | undefined;
    const hostDb = new DatabaseSync(join(input.dir, 'host.sqlite'), { readOnly: true });
    try {
      const recorded = hostDb
        .prepare('SELECT receiptId FROM durable_approval_sessions_v1 WHERE sessionId=?')
        .get(id) as { receiptId: string | null } | undefined;
      return {
        ...effectCounts(),
        receiptId: receipt?.receiptId,
        acceptedReceiptId: recorded?.receiptId,
      };
    } finally {
      hostDb.close();
    }
  }
  const plain = input.variant === 'ordinary';
  const finance = plain
    ? defineTool({
        name: 'finance',
        description: 'Plain pause',
        execute: () => askHuman({ question: 'Your value?' }),
      })
    : registerFinance(
        financeChart(counts, true, true, false, () => store.runEffect()),
        input.variant,
      );
  const proposal = {
    toolCalls: [
      { id: 'vip', name: 'vip_lookup', args: {} },
      { id: 'finance', name: 'finance', args: {} },
    ],
  };
  const final = { content: 'Scripted host turn finished' };
  const scripted = mock({ replies: input.answer ? [final] : [proposal, final] });
  const modelValues: string[] = [];
  let modelCalls = 0;
  const agent = Agent.create({
    provider: {
      ...scripted,
      complete(request) {
        modelCalls++;
        assert.ok(!JSON.stringify(request).includes(secret));
        for (const row of request.messages)
          if (row.role === 'tool' && row.toolName === 'finance') {
            modelValues.push(
              typeof row.content === 'string' ? row.content : JSON.stringify(row.content),
            );
          }
        const actual = modelValues.at(-1)?.match(/Receipt [a-f0-9-]{36}/)?.[0];
        return actual
          ? mock({ replies: [{ content: actual }] }).complete(request)
          : scripted.complete(request);
      },
    },
    model: 'mock',
    ...(input.history && {
      artifacts: {
        store: archive,
        recordings: input.denyHistory === 'index' ? { layout: 'parts' as const } : (true as const),
      },
    }),
    reactMode: 'dynamic',
    maxIterations: 3,
    ...(plain ? {} : { redact: { keys: ['internal'] } }),
  })
    .tool(
      defineTool({
        name: 'vip_lookup',
        description: 'Look up VIP',
        execute: () => lookupVip(counts),
      }),
    )
    .tool(finance)
    .build();
  const nativePayloads: unknown[] = [];
  agent.on('agentfootprint.stream.tool_end', ({ payload }) => {
    assert.ok(!JSON.stringify(payload).includes(secret));
    nativePayloads.push(payload);
  });
  const transport = inProcessHost();
  const host = await standingAgent({
    agent,
    host: input.http ? nodeHost({ port: 0, hostname: '127.0.0.1' }) : transport,
    sessions: store,
    identity: verifier(),
    ...(input.sealFailure && {
      sealRequest: () => {
        throw new Error('PRIVATE_SEALER_SENTINEL');
      },
    }),
  });
  try {
    const headers = input.foreign ? BOB : ALICE;
    const message = {
      input: input.answer ? '' : 'Check VIP and obtain approval',
      sessionId: id,
      ...(input.answer && {
        decision: plain
          ? 'ordinary-reply'
          : {
              requestId: input.answer,
              answer: { approved: input.approved === true },
            },
      }),
    };
    let httpStatus: number | undefined;
    let reply: DeliveredReply;
    if (input.http) {
      const response = await fetch(`${(host as NodeHostHandle).url}/invoke`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(message),
      });
      httpStatus = response.status;
      reply = (await response.json()) as DeliveredReply;
    } else {
      reply = await transport.deliver({ ...message, headers });
    }
    assert.ok(!JSON.stringify(reply).includes(secret));
    return {
      ...effectCounts(),
      counts,
      modelCalls,
      modelValues,
      nativePayloads,
      authorizations,
      pid: process.pid,
      requestId: (reply.awaiting?.pauseData as { expects?: { requestId?: string } } | undefined)
        ?.expects?.requestId,
      waiting: reply.awaiting !== undefined,
      output: reply.output,
      code: reply.code,
      httpStatus,
      error: reply.error,
    };
  } finally {
    await host.close();
  }
}
try {
  console.log(JSON.stringify(await run()));
} finally {
  store.close();
  effectDb.close();
}
