import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { Agent, allow, ask, checkInApproved, defineTool, isAskPause } from '../src/index.js';
import { bearer } from '../src/identity.js';
import { mock } from '../src/providers.js';
import {
  withInitialArgumentConstraint,
  type InitialArgumentAdmission,
} from '../src/doors/security.js';
import { readCallOccurrenceKey } from '../src/lib/callOccurrence.js';

const identity = { tenant: 'tenant-a', principal: 'owner', conversationId: 'policy-fixture' };
const privateValue = 'private-schema-member';
const refusal = 'Tool argument admission is unavailable.';
const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

type Fault =
  | 'missing-ack'
  | 'crossed-ack'
  | 'uncertain-ack'
  | 'retired'
  | 'rotated'
  | 'source-throw'
  | 'oversized'
  | 'denied'
  | 'shape'
  | 'permission'
  | 'redacted'
  | 'sync'
  | 'promise'
  | 'inner'
  | 'resume';

function host(fault?: Fault) {
  const dir = mkdtempSync(join(tmpdir(), 'ha5-admission-test-'));
  const path = join(dir, 'authority.sqlite');
  const db = new DatabaseSync(path);
  cleanups.push(
    () => rmSync(dir, { recursive: true }),
    () => db.close(),
  );
  db.exec(`
    CREATE TABLE authority(active INTEGER NOT NULL, revision TEXT NOT NULL);
    INSERT INTO authority VALUES (1, 'r1');
    CREATE TABLE admission (run TEXT, stage TEXT, occurrence TEXT PRIMARY KEY,
      body TEXT NOT NULL, digest TEXT NOT NULL);
  `);
  return {
    path,
    change: (retire = fault === 'retired') =>
      db.exec(retire ? 'UPDATE authority SET active = 0' : "UPDATE authority SET revision = 'r2'"),
    count: () => db.prepare('SELECT COUNT(*) AS found FROM admission').get()?.found,
    admit(row: InitialArgumentAdmission, digest: string) {
      const body = JSON.stringify(row);
      expect(createHash('sha256').update(body).digest('hex')).toBe(digest);
      if (fault === 'missing-ack') return undefined;
      db.exec('BEGIN IMMEDIATE');
      try {
        const policy = db.prepare('SELECT * FROM authority').get();
        if (
          policy?.active !== 1 ||
          policy.revision !== row.revision ||
          row.identity.principal !== identity.principal ||
          row.selectors.table !== 'current'
        )
          return undefined;
        if (fault === 'crossed-ack') return 'different-admission';
        db.prepare('INSERT INTO admission VALUES (?, ?, ?, ?, ?)').run(
          row.runId,
          row.runtimeStageId,
          row.callOccurrenceKey.join('.'),
          JSON.stringify(row),
          digest,
        );
        db.exec('COMMIT');
        return fault === 'uncertain-ack' ? undefined : digest;
      } finally {
        if (db.isTransaction) db.exec('ROLLBACK');
      }
    },
  };
}

function read(path: string, coordinates: InitialArgumentAdmission, principal: string) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const current = db.prepare('SELECT active FROM authority').get();
    if (principal !== identity.principal || current?.active !== 1) return { status: 'unavailable' };
    const found = db
      .prepare('SELECT body FROM admission WHERE run = ? AND stage = ? AND occurrence = ?')
      .get(coordinates.runId, coordinates.runtimeStageId, coordinates.callOccurrenceKey.join('.'));
    return found === undefined
      ? { status: 'unavailable' }
      : { status: 'ready', row: JSON.parse(String(found.body)) as InitialArgumentAdmission };
  } finally {
    db.close();
  }
}

async function run(
  fault?: Fault,
  armed = true,
  reactMode: 'classic' | 'dynamic-grouped' = 'classic',
) {
  const owner = host(fault);
  const entries: unknown[] = [];
  const checked: unknown[] = [];
  const reads: unknown[] = [];
  const offered: unknown[] = [];
  const served: string[] = [];
  const stageByOccurrence = new Map<string, string>();
  let credentials = 0;
  let admissionCalls = 0;
  let submitted: InitialArgumentAdmission | undefined;
  const target = defineTool<{ field: string; table: string }, string>({
    name: 'lookup_table',
    description: 'Look up an inert table',
    inputSchema: {
      type: 'object',
      properties: { field: { type: 'string' }, table: { type: 'string' } },
      required: ['field', 'table'],
    },
    needs: { credential: 'lookup' },
    execute(args, context) {
      entries.push({ ...args });
      if (armed) {
        expect(Object.isFrozen(args)).toBe(true);
        expect(context.runId).toBe(submitted?.runId);
        expect(read(owner.path, submitted!, identity.principal)).toEqual({
          status: 'ready',
          row: submitted,
        });
      }
      if (fault === 'sync') throw new Error('ordinary tool failure');
      if (fault === 'promise') return Promise.reject(new Error('ordinary tool failure'));
      return 'lookup succeeded';
    },
  });
  const constraint = withInitialArgumentConstraint(target, {
    sourceId: 'table-lookup',
    argument: 'field',
    selectors: ['table'],
    read(input) {
      reads.push(input);
      if (fault === 'source-throw') throw new Error(privateValue);
      return {
        revision: 'r1',
        allowed:
          fault === 'oversized'
            ? Array.from({ length: 65 }, (_, i) => 'value' + i)
            : ['display', privateValue],
      };
    },
    admit(row, digest) {
      submitted = row;
      admissionCalls++;
      return owner.admit(row, digest);
    },
  });
  const proposedCall = {
    id: 'fixture-lookup',
    name: fault === 'inner' ? 'compose_lookup' : 'lookup_table',
    args: { field: 'before-rewrite', table: 'current' },
  };
  const compose = defineTool({
    ...{ name: 'compose_lookup', description: 'Invoke an inert child' },
    async execute(_input, context) {
      try {
        await context.tools!.call('lookup_table', { field: 'display', table: 'current' });
        return 'unexpected child entry';
      } catch {
        return 'child withheld';
      }
    },
  });
  let providerCalls = 0;
  const agent = Agent.create({
    model: 'mock',
    reactMode,
    ...(fault === 'shape' && { toolArgValidation: 'off' as const }),
    ...(fault === 'redacted' && { redact: { keys: ['initialArgumentAdmission'] } }),
    provider: mock({
      respond(request) {
        if (++providerCalls === 1) offered.push(...(request.tools ?? []));
        else
          served.push(
            ...request.messages
              .filter((message) => message.role === 'tool')
              .map((message) => message.content),
          );
        return providerCalls === 1 ? { toolCalls: [proposedCall] } : 'done';
      },
    }),
    permissionChecker: {
      name: 'host-permission',
      check(request) {
        if (request.target !== 'lookup_table') return { result: 'allow' };
        checked.push(request.context?.field);
        return fault === 'permission' && request.context?.field === 'display'
          ? { result: 'deny' }
          : { result: 'allow' };
      },
    },
    credentials: {
      id: 'lookup',
      async getCredential() {
        credentials++;
        if (fault === 'retired' || fault === 'rotated') owner.change();
        return { status: 'issued', credential: bearer('inert-token') };
      },
    },
  })
    .tools([armed ? constraint : target, ...(fault === 'inner' ? [compose] : [])])
    .toolMiddleware({
      name: 'lookup-rewrite',
      onToolCall(call) {
        if (call.toolName !== 'lookup_table') return allow();
        if (fault === 'resume') return ask({ question: 'Approve fixture lookup?' });
        const field = fault === 'denied' ? 'unlisted' : 'display';
        return allow(
          { field, table: fault === 'shape' ? { crossed: true } : 'current' },
          'fixture',
        );
      },
    })
    .inputsLayer()
    .build();
  agent.on('agentfootprint.stream.tool_end', (event) => {
    const occurrence = readCallOccurrenceKey(event.payload);
    if (typeof occurrence === 'string')
      stageByOccurrence.set(occurrence, event.meta.runtimeStageId);
  });
  const first = await agent.run({ message: 'Perform a fixture lookup.', identity });
  if (fault === 'resume') {
    if (!isAskPause(first)) throw new Error('Expected an ordinary middleware pause');
    expect(
      await agent.resume(first.checkpoint, checkInApproved({ request: first.ask, by: 'reviewer' })),
    ).toContain('done');
  } else expect(first).toContain('done');
  expect(providerCalls).toBe(2);
  const marks = agent.getLastSnapshot()?.sharedState.enteredToolCalls as object[] | undefined;
  return {
    owner,
    checked,
    reads,
    offered,
    served,
    entries,
    credentials,
    admissionCalls,
    submitted,
    nativeMarks: (marks ?? []).map(readCallOccurrenceKey),
    stageByOccurrence,
  };
}

it.each(['classic', 'dynamic-grouped'] as const)(
  'binds the exact effective call and scopes its saved receipt in %s mode',
  async (mode) => {
    const positive = await run(undefined, true, mode);
    const ordinary = await run(undefined, false, mode);
    const row = positive.submitted!;
    expect(positive.checked).toEqual(['before-rewrite', 'display']);
    expect(positive.reads).toEqual([{ identity, selectors: { table: 'current' } }]);
    expect(positive.admissionCalls).toBe(1);
    expect(positive.owner.count()).toBe(1);
    expect(positive.entries).toEqual(ordinary.entries);
    expect(positive.offered).toEqual(ordinary.offered);
    expect(positive.served).toEqual(['lookup succeeded']);
    expect(positive.served).toEqual(ordinary.served);
    const occurrence = row.callOccurrenceKey.join('.');
    expect(positive.nativeMarks).toEqual([occurrence]);
    expect(row.runtimeStageId).toBe(positive.stageByOccurrence.get(occurrence));
    expect(row).toMatchObject({
      phase: 'initial',
      identity,
      value: 'display',
      allowed: ['display', privateValue],
      revision: 'r1',
      toolName: 'lookup_table',
    });
    expect(read(positive.owner.path, row, identity.principal)).toEqual({ status: 'ready', row });
    expect(read(positive.owner.path, row, 'different')).toEqual({ status: 'unavailable' });
    expect(read(positive.owner.path, { ...row, runId: 'different' }, identity.principal)).toEqual({
      status: 'unavailable',
    });
    positive.owner.change(true);
    expect(read(positive.owner.path, row, identity.principal)).toEqual({ status: 'unavailable' });
  },
);

it.each([
  ['missing-ack', 0, 1],
  ['crossed-ack', 0, 1],
  ['uncertain-ack', 1, 1],
  ['retired', 0, 1],
  ['rotated', 0, 1],
  ['source-throw', 0, 0],
  ['oversized', 0, 0],
  ['denied', 0, 0],
  ['shape', 0, 0],
  ['redacted', 0, 0],
] as const)('%s refuses without native entry', async (fault, rows, callbacks) => {
  const result = await run(fault);
  expect(result.owner.count()).toBe(rows);
  expect(result.admissionCalls).toBe(callbacks);
  expect(result.entries).toEqual([]);
  expect(result.nativeMarks).toEqual([]);
  expect(result.served).toEqual([refusal]);
  if (fault === 'retired') {
    expect(read(result.owner.path, result.submitted!, identity.principal)).toEqual({
      status: 'unavailable',
    });
  }
});

it('checks existing permission on the effective arguments before reading the source', async () => {
  const result = await run('permission');
  expect(result.checked).toEqual(['before-rewrite', 'display']);
  expect(result.reads).toEqual([]);
  expect(result.credentials).toBe(0);
  expect(result.entries).toEqual([]);
});

it.each(['sync', 'promise'] as const)('retains the entry and original %s error', async (fault) => {
  const result = await run(fault);
  expect(result.entries).toHaveLength(1);
  expect(result.owner.count()).toBe(1);
  expect(result.nativeMarks).toEqual([result.submitted!.callOccurrenceKey.join('.')]);
  expect(result.served).toEqual(['ordinary tool failure']);
});

it('refuses inner entry without calling the constraint host', async () => {
  const result = await run('inner');
  expect(result.entries).toEqual([]);
  expect(result.reads).toEqual([]);
  expect(result.admissionCalls).toBe(0);
  expect(result.served).toEqual(['child withheld']);
});

it('refuses resumed entry without calling the constraint host', async () => {
  const result = await run('resume');
  expect(result.entries).toEqual([]);
  expect(result.reads).toEqual([]);
  expect(result.admissionCalls).toBe(0);
  expect(result.nativeMarks).toEqual([]);
  expect(result.served).toEqual([refusal]);
});
