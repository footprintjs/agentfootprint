import { flowChart } from 'footprintjs';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import {
  Agent,
  allow,
  ask,
  checkInApproved,
  defineTool,
  flowchartAsTool,
  isAskPause,
} from '../src/index.js';
import { bearer, requestContext, type CredentialRequest } from '../src/identity.js';
import { mock } from '../src/providers.js';
import { recordRun } from '../src/observe.js';
import {
  withInitialArgumentConstraint,
  type InitialArgumentAdmission,
} from '../src/doors/security.js';
import type { InitialArgumentAdmissionRecord } from '../src/core/agent/honesty/initialArgumentAdmissionRecord.js';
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
  | 'governed-denied'
  | 'identity-before-ack'
  | 'identity-during-policy'
  | 'identity-before-credential-send'
  | 'identity-in-credential-getter'
  | 'stable-credential-getter'
  | 'credential-unavailable'
  | 'inherited-ceiling'
  | 'identity-during-ack'
  | 'chart-visible'
  | 'chart-hidden'
  | 'chart-hidden-late'
  | 'redacted'
  | 'masked-revision'
  | 'duplicate-id'
  | 'record-cap'
  | 'sync'
  | 'promise'
  | 'inner'
  | 'resume-after-admission'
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
  profile: 'plain' | 'class' | 'governed' = 'plain',
  capture = false,
) {
  const owner = host(fault);
  const suppliedIdentity = { ...identity };
  const seenIdentities: Array<{ principal?: string; frozen: boolean }> = [];
  const chartRedaction = { keys: [fault === 'chart-hidden' ? 'table' : 'unrelated'] };
  const entries: unknown[] = [];
  const checked: unknown[] = [];
  const policyChecks: unknown[] = [];
  const policyPrincipals: Array<string | undefined> = [];
  const reads: unknown[] = [];
  const offered: unknown[] = [];
  const served: string[] = [];
  const stageByOccurrence = new Map<string, string>();
  const credentialRequests: unknown[] = [];
  const credentialHandles: boolean[] = [];
  const handle = requestContext({ secrets: { fixture: 'inert' } });
  let credentialGetterReads = 0;
  const handlerCredentials: boolean[] = [];
  let credentials = 0;
  let credentialEvents = 0;
  let admissionCalls = 0;
  let submitted: InitialArgumentAdmission | undefined;
  const originalField = profile === 'plain' ? 'before-rewrite' : 'north';
  const effectiveField =
    profile === 'governed' ? 'south' : profile === 'class' ? 'north' : 'display';
  const plain = defineTool<{ field: string; table: string }, string>({
    name: 'lookup_table',
    description: 'Look up an inert table',
    inputSchema: {
      type: 'object',
      properties: { field: { type: 'string' }, table: { type: 'string' } },
      required: ['field', 'table'],
    },
    needs: { credential: 'lookup', scopes: ['fixture:read'], mode: 'user' },
    ...(profile === 'governed' && { capabilities: ['user_data'] as const }),
    execute(args, context) {
      entries.push({ ...args });
      handlerCredentials.push(context.credential !== undefined);
      seenIdentities.push({
        principal: context.identity?.principal,
        frozen: Object.isFrozen(context.identity),
      });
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
      return profile === 'governed' ? 'observed:' + args.field : 'lookup succeeded';
    },
  });
  class Lookup {
    readonly schema = plain.schema;
    readonly #needs = plain.needs;

    get needs() {
      return this.#needs;
    }
    readonly #prefix = 'observed:';

    get resultCeiling() {
      return fault === 'inherited-ceiling' ? { maxChars: 5 } : undefined;
    }

    get capabilities() {
      return ['user_data'] as const;
    }

    execute(...[args, context]: Parameters<typeof plain.execute>) {
      const result = this.#prefix + args.field;
      plain.execute(args, context);
      return result;
    }
  }
  const chart =
    fault === 'chart-visible' || fault === 'chart-hidden' || fault === 'chart-hidden-late'
      ? flowchartAsTool({
          name: plain.schema.name,
          description: plain.schema.description,
          inputSchema: plain.schema.inputSchema,
          redact: chartRedaction,
          flowchart: flowChart<{ result: string }>(
            'Fixture lookup',
            (scope) => {
              entries.push('chart entered');
              scope.result = 'chart complete';
            },
            'lookup',
          ).build(),
          resultMapper: () => 'chart complete',
        })
      : undefined;
  const target = chart
    ? { ...chart, needs: plain.needs }
    : profile === 'class'
    ? new Lookup()
    : plain;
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
            : [effectiveField, privateValue],
      };
    },
    admit(row, digest) {
      submitted = row;
      admissionCalls++;
      const acknowledgement = owner.admit(row, digest);
      if (fault === 'identity-during-ack') suppliedIdentity.principal = 'replacement';
      return acknowledgement;
    },
  });
  const proposedCall = {
    id: 'fixture-lookup',
    name: fault === 'inner' ? 'compose_lookup' : 'lookup_table',
    args: { field: originalField, table: 'current' },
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
  async function getCredential(request: CredentialRequest) {
    credentials++;
    credentialRequests.push({
      service: request.service,
      identity: request.identity,
      scopes: request.scopes,
      mode: request.mode,
    });
    credentialHandles.push(request.request === handle);
    if (fault === 'credential-unavailable') throw new Error('fixture credential unavailable');
    if (fault === 'identity-before-ack') suppliedIdentity.principal = 'replacement';
    if (fault === 'chart-hidden-late') chartRedaction.keys.push('table');
    if (fault === 'retired' || fault === 'rotated') owner.change();
    return { status: 'issued' as const, credential: bearer('inert-token') };
  }
  class GetterCredentialProvider {
    readonly id = 'lookup';
    readonly #get = getCredential;

    get getCredential() {
      if (credentialEvents > 0) {
        credentialGetterReads++;
        if (fault === 'identity-in-credential-getter') suppliedIdentity.principal = 'replacement';
      }
      return this.send;
    }

    send(request: CredentialRequest) {
      return this.#get(request);
    }
  }
  let providerCalls = 0;
  const agent = Agent.create({
    model: 'mock',
    reactMode,
    ...(fault === 'shape' && { toolArgValidation: 'off' as const }),
    ...(fault === 'redacted' && { redact: { keys: ['initialArgumentAdmission'] } }),
    ...(fault === 'masked-revision' && {
      redact: { fields: { initialArgumentAdmission: ['revision'] } },
    }),
    provider: mock({
      respond(request) {
        if (++providerCalls === 1) offered.push(...(request.tools ?? []));
        else
          served.push(
            ...request.messages
              .filter((message) => message.role === 'tool')
              .map((message) => message.content),
          );
        return providerCalls === 1
          ? {
              toolCalls:
                fault === 'resume-after-admission'
                  ? [{ ...proposedCall, id: 'fixture-first' }, proposedCall]
                  : Array.from(
                      { length: fault === 'record-cap' ? 65 : fault === 'duplicate-id' ? 2 : 1 },
                      () => proposedCall,
                    ),
            }
          : 'done';
      },
    }),
    permissionChecker: {
      name: 'host-permission',
      ...(profile !== 'plain' && { governs: ['user_data'] as const }),
      check(request) {
        if (request.target !== 'lookup_table') return { result: 'allow' };
        const field = request.context?.field;
        checked.push(field);
        policyPrincipals.push(request.identity?.principal);
        if (
          fault === 'identity-during-policy' &&
          request.capability === 'tool_call' &&
          field === 'south'
        )
          suppliedIdentity.principal = 'replacement';
        policyChecks.push([request.capability, field, Object.isFrozen(request.context)]);
        if (
          request.capability === 'user_data' &&
          field === 'south' &&
          fault === 'governed-denied'
        ) {
          return { result: 'deny', rationale: 'effective field withheld' };
        }
        return fault === 'permission' && field === 'display'
          ? { result: 'deny' }
          : { result: 'allow' };
      },
    },
    credentials:
      fault === 'identity-in-credential-getter' || fault === 'stable-credential-getter'
        ? new GetterCredentialProvider()
        : { id: 'lookup', getCredential },
  })
    .tools([armed ? constraint : target, ...(fault === 'inner' ? [compose] : [])])
    .toolMiddleware({
      name: 'lookup-rewrite',
      onToolCall(call) {
        if (call.toolName !== 'lookup_table') return allow();
        if (
          fault === 'resume' ||
          (fault === 'resume-after-admission' && call.toolCallId === 'fixture-lookup')
        )
          return ask({ question: 'Approve fixture lookup?' });
        const field = fault === 'denied' ? 'unlisted' : effectiveField;
        return allow(
          { field, table: fault === 'shape' ? { crossed: true } : 'current' },
          'fixture',
        );
      },
    })
    .inputsLayer()
    .build();
  let recorder = capture ? recordRun(agent) : undefined;
  let pausedRecording: unknown;
  agent.on('agentfootprint.stream.tool_end', (event) => {
    const occurrence = readCallOccurrenceKey(event.payload);
    if (typeof occurrence === 'string')
      stageByOccurrence.set(occurrence, event.meta.runtimeStageId);
  });
  agent.on('agentfootprint.credential.requested', () => {
    credentialEvents++;
    if (fault === 'identity-before-credential-send') suppliedIdentity.principal = 'replacement';
  });
  const first = await agent.run(
    { message: 'Perform a fixture lookup.', identity: suppliedIdentity },
    { request: handle },
  );
  if (fault === 'resume' || fault === 'resume-after-admission') {
    if (!isAskPause(first)) throw new Error('Expected an ordinary middleware pause');
    let checkpoint = first.checkpoint;
    if (fault === 'resume-after-admission') {
      pausedRecording = recorder?.toRecording();
      recorder?.stop();
      recorder = recordRun(agent);
      expect(JSON.stringify(pausedRecording)).toContain(privateValue);
      expect(JSON.stringify(checkpoint)).not.toContain('initialArgumentAdmission');
      const oldRecord = (
        pausedRecording as {
          snapshot: { sharedState: { initialArgumentAdmission?: InitialArgumentAdmissionRecord } };
        }
      ).snapshot.sharedState.initialArgumentAdmission;
      expect(oldRecord?.rows[0]?.status).toBe('admitted');
      // The incoming boundary also rejects a host's copy of the original
      // observation reattached to an otherwise valid native continuation.
      checkpoint = JSON.parse(
        JSON.stringify({
          ...checkpoint,
          sharedState: { ...checkpoint.sharedState, initialArgumentAdmission: oldRecord },
        }),
      );
    }
    expect(
      await agent.resume(
        checkpoint,
        checkInApproved({ request: first.ask, by: 'reviewer' }),
        fault === 'resume-after-admission'
          ? {
              redact: {
                fields: { initialArgumentAdmission: ['allowed', 'revision', 'value', 'digest'] },
              },
            }
          : undefined,
      ),
    ).toContain('done');
  } else expect(first).toContain('done');
  expect(providerCalls).toBe(2);
  const marks = agent.getLastSnapshot()?.sharedState.enteredToolCalls as object[] | undefined;
  const recording =
    recorder === undefined ? undefined : JSON.parse(JSON.stringify(recorder.toRecording()));
  recorder?.stop();
  return {
    owner,
    checked,
    policyChecks,
    policyPrincipals,
    seenIdentities,
    suppliedIdentity,
    reads,
    offered,
    served,
    entries,
    credentials,
    credentialRequests,
    credentialEvents,
    credentialGetterReads,
    credentialHandles,
    handlerCredentials,
    admissionCalls,
    submitted,
    nativeMarks: (marks ?? []).map(readCallOccurrenceKey),
    stageByOccurrence,
    recording,
  };
}

it.each(['classic', 'dynamic-grouped'] as const)(
  'binds the exact effective call and scopes its saved receipt in %s mode',
  async (mode) => {
    const positive = await run(undefined, true, mode);
    const ordinary = await run(undefined, false, mode);
    const row = positive.submitted!;
    // The last question comes right before the tool starts: the source and the credential took time.
    expect(positive.checked).toEqual(['before-rewrite', 'display', 'display']);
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

it.each(['classic', 'dynamic-grouped'] as const)(
  'invokes the original registered class receiver in %s mode',
  async (mode) => {
    const ordinary = await run(undefined, false, mode, 'class');
    const enrolled = await run(undefined, true, mode, 'class');
    expect(ordinary.served).toEqual(['observed:north']);
    expect(ordinary.nativeMarks).toHaveLength(1);
    expect(ordinary.owner.count()).toBe(0);
    const oneQuestion = [
      ['tool_call', 'north', true],
      ['user_data', 'north', true],
    ];
    // Once when the call is proposed, once more after its credential was fetched.
    expect(ordinary.policyChecks).toEqual([...oneQuestion, ...oneQuestion]);
    expect(enrolled.served).toEqual(ordinary.served);
    // The enrolled call also asks before it reads the argument source.
    expect(enrolled.policyChecks).toEqual([...oneQuestion, ...oneQuestion, ...oneQuestion]);
    expect(enrolled.entries).toEqual([{ field: 'north', table: 'current' }]);
    expect(enrolled.entries).toEqual(ordinary.entries);
    expect(enrolled.offered).toEqual(ordinary.offered);
    expect(enrolled.owner.count()).toBe(1);
    expect(enrolled.nativeMarks).toEqual([enrolled.submitted!.callOccurrenceKey.join('.')]);
  },
);

it.each(['classic', 'dynamic-grouped'] as const)(
  'checks governed permission on the frozen rewrite before reading private values in %s mode',
  async (mode) => {
    const ordinary = await run(undefined, false, mode, 'governed');
    const ordinaryDenied = await run('governed-denied', false, mode, 'governed');
    const allowed = await run(undefined, true, mode, 'governed');
    const denied = await run('governed-denied', true, mode, 'governed');
    const proposedChecks = [
      ['tool_call', 'north', true],
      ['user_data', 'north', true],
    ];
    const rewrittenChecks = [
      ['tool_call', 'south', true],
      ['user_data', 'south', true],
    ];
    const effectiveChecks = [...proposedChecks, ...rewrittenChecks];
    // Without the constraint the rewrite is asked about once, right before the tool starts.
    expect(ordinary.policyChecks).toEqual(effectiveChecks);
    expect(ordinary.served).toEqual(['observed:south']);
    expect(ordinary.owner.count()).toBe(0);
    expect(ordinary.nativeMarks).toHaveLength(1);
    expect(ordinaryDenied.policyChecks).toEqual(effectiveChecks);
    expect(ordinaryDenied.credentials).toBe(1);
    expect(ordinaryDenied.entries).toEqual([]);
    expect(ordinaryDenied.nativeMarks).toEqual([]);
    expect(ordinaryDenied.served).toEqual(['[permission denied: effective field withheld]']);
    expect(denied.reads).toEqual([]);
    expect(denied.admissionCalls).toBe(0);
    expect(denied.owner.count()).toBe(0);
    expect(denied.credentials).toBe(0);
    expect(denied.entries).toEqual([]);
    expect(denied.nativeMarks).toEqual([]);
    // Asked before the private values are read, and again after that read and the credential.
    expect(allowed.policyChecks).toEqual([...effectiveChecks, ...rewrittenChecks]);
    expect(allowed.served).toEqual(ordinary.served);
    expect(allowed.reads).toHaveLength(1);
    expect(allowed.owner.count()).toBe(1);
    expect(allowed.submitted?.value).toBe('south');
    expect(allowed.nativeMarks).toHaveLength(1);
    expect(denied.policyChecks).toEqual(effectiveChecks);
    expect(denied.served).toEqual(['[permission denied: effective field withheld]']);
  },
);

it.each(['classic', 'dynamic-grouped'] as const)(
  'hands the exact admitted identity to the handler after acknowledgement in %s mode',
  async (mode) => {
    const stable = await run(undefined, true, mode);
    const before = await run('identity-before-ack', true, mode);
    const during = await run('identity-during-ack', true, mode);
    const ordinary = await run('identity-before-ack', false, mode);
    const duringPolicy = await run('identity-during-policy', true, mode, 'governed');

    expect(before.suppliedIdentity.principal).toBe('replacement');
    expect(before.admissionCalls).toBe(0);
    expect(before.owner.count()).toBe(0);
    expect(before.seenIdentities).toEqual([]);
    expect(before.nativeMarks).toEqual([]);
    expect(before.served).toEqual([refusal]);
    expect(during.suppliedIdentity.principal).toBe('replacement');
    expect(during.submitted?.identity.principal).toBe('owner');
    expect(during.owner.count()).toBe(1);
    expect(during.seenIdentities).toEqual([{ principal: 'owner', frozen: true }]);
    expect(stable.seenIdentities).toEqual([{ principal: 'owner', frozen: true }]);
    expect(during.nativeMarks).toHaveLength(1);
    expect(during.served).toEqual(['lookup succeeded']);
    expect(ordinary.owner.count()).toBe(0);
    expect(duringPolicy.suppliedIdentity.principal).toBe('replacement');
    expect(duringPolicy.policyPrincipals).toEqual(['owner', 'owner', 'owner', 'owner']);
    expect(duringPolicy.reads).toEqual([{ identity, selectors: { table: 'current' } }]);
    expect(duringPolicy.admissionCalls).toBe(0);
    expect(duringPolicy.owner.count()).toBe(0);
    expect(duringPolicy.nativeMarks).toEqual([]);
    expect(duringPolicy.served).toEqual([refusal]);
    expect(ordinary.seenIdentities).toEqual([{ principal: 'replacement', frozen: false }]);
    expect(ordinary.served).toEqual(['lookup succeeded']);
  },
);

it.each(['classic', 'dynamic-grouped'] as const)(
  'uses the actual chart argument view before source and again before entry in %s mode',
  async (mode) => {
    const ordinary = await run('chart-hidden', false, mode);
    const visible = await run('chart-visible', true, mode);
    const hidden = await run('chart-hidden', true, mode);
    const later = await run('chart-hidden-late', true, mode);

    expect(ordinary.entries).toEqual(['chart entered']);
    expect(ordinary.served).toEqual(['chart complete']);
    expect(ordinary.owner.count()).toBe(0);
    expect(visible.reads).toEqual([{ identity, selectors: { table: 'current' } }]);
    expect(visible.owner.count()).toBe(1);
    expect(visible.entries).toEqual(ordinary.entries);
    expect(visible.served).toEqual(ordinary.served);
    expect(visible.offered).toEqual(ordinary.offered);
    expect(hidden.reads).toEqual([]);
    expect(hidden.credentials).toBe(0);
    expect(later.reads).toEqual(visible.reads);
    expect(later.credentials).toBe(1);
    for (const result of [hidden, later]) {
      expect(result.admissionCalls).toBe(0);
      expect(result.owner.count()).toBe(0);
      expect(result.entries).toEqual([]);
      expect(result.nativeMarks).toEqual([]);
      expect(result.served).toEqual([refusal]);
    }
  },
);

const expectedCredentialRequest = {
  service: 'lookup',
  identity: { principal: identity.principal, tenant: identity.tenant },
  scopes: ['fixture:read'],
  mode: 'user',
};

it.each(['classic', 'dynamic-grouped'] as const)(
  'keeps an inherited credential gate and passes only the issued credential in %s mode',
  async (mode) => {
    for (const armed of [false, true]) {
      const refused = await run('credential-unavailable', armed, mode, 'class');
      expect(refused.credentialRequests).toEqual([expectedCredentialRequest]);
      expect(refused.admissionCalls).toBe(0);
      expect(refused.owner.count()).toBe(0);
      expect(refused.entries).toEqual([]);
      expect(refused.nativeMarks).toEqual([]);
      expect(refused.served).toEqual([
        "credential error for 'lookup': fixture credential unavailable",
      ]);

      const issued = await run(undefined, armed, mode, 'class');
      expect(issued.credentialRequests).toEqual([expectedCredentialRequest]);
      expect(issued.handlerCredentials).toEqual([true]);
      expect(issued.nativeMarks).toHaveLength(1);
      expect(issued.served).toEqual(['observed:north']);
      expect(issued.owner.count()).toBe(armed ? 1 : 0);
    }
  },
);

it.each(['classic', 'dynamic-grouped'] as const)(
  'checks the exact admitted identity at credential entry in %s mode',
  async (mode) => {
    const early = await run('identity-during-policy', true, mode, 'governed');
    const late = await run('identity-before-credential-send', true, mode, 'governed');
    const ordinary = await run('identity-before-credential-send', false, mode, 'class');
    expect({ early: early.credentialRequests, late: late.credentialRequests }).toEqual({
      early: [],
      late: [],
    });
    expect(early.credentialEvents).toBe(0);
    expect(late.credentialEvents).toBe(1);
    for (const result of [early, late]) {
      expect(result.suppliedIdentity.principal).toBe('replacement');
      expect(result.reads).toEqual([{ identity, selectors: { table: 'current' } }]);
      expect(result.admissionCalls).toBe(0);
      expect(result.owner.count()).toBe(0);
      expect(result.entries).toEqual([]);
      expect(result.nativeMarks).toEqual([]);
      expect(result.served).toEqual([refusal]);
    }
    expect(ordinary.suppliedIdentity.principal).toBe('replacement');
    expect(ordinary.credentialRequests).toEqual([expectedCredentialRequest]);
    expect(ordinary.handlerCredentials).toEqual([true]);
    expect(ordinary.nativeMarks).toHaveLength(1);
    expect(ordinary.served).toEqual(['observed:north']);
  },
);

it.each(['classic', 'dynamic-grouped'] as const)(
  'preserves the native result ceiling declared by a class getter in %s mode',
  async (mode) => {
    const ordinary = await run('inherited-ceiling', false, mode, 'class');
    const enrolled = await run('inherited-ceiling', true, mode, 'class');
    expect(ordinary.served[0]).toContain('5-char ceiling');
    expect(enrolled.served).toEqual(ordinary.served);
    expect(enrolled.handlerCredentials).toEqual([true]);
    expect(enrolled.nativeMarks).toHaveLength(1);
    expect(enrolled.owner.count()).toBe(1);
  },
);

it.each(['classic', 'dynamic-grouped'] as const)(
  'checks identity after resolving the real credential provider method in %s mode',
  async (mode) => {
    const stable = await run('stable-credential-getter', true, mode, 'class');
    const stale = await run('identity-in-credential-getter', true, mode, 'class');
    const ordinary = await run('identity-in-credential-getter', false, mode, 'class');

    expect(stable.credentialGetterReads).toBe(1);
    expect(stable.credentialRequests).toEqual([expectedCredentialRequest]);
    expect(stable.credentialHandles).toEqual([true]);
    expect(stable.handlerCredentials).toEqual([true]);
    expect(stable.owner.count()).toBe(1);
    expect(stable.nativeMarks).toHaveLength(1);
    expect(stable.served).toEqual(['observed:north']);

    expect(stale.credentialGetterReads).toBe(1);
    expect(stale.suppliedIdentity.principal).toBe('replacement');
    expect(stale.credentialRequests).toEqual([]);
    expect(stale.credentialHandles).toEqual([]);
    expect(stale.admissionCalls).toBe(0);
    expect(stale.owner.count()).toBe(0);
    expect(stale.entries).toEqual([]);
    expect(stale.nativeMarks).toEqual([]);
    expect(stale.served).toEqual([refusal]);

    expect(ordinary.credentialGetterReads).toBe(1);
    expect(ordinary.suppliedIdentity.principal).toBe('replacement');
    expect(ordinary.credentialRequests).toEqual([expectedCredentialRequest]);
    expect(ordinary.credentialHandles).toEqual([true]);
    expect(ordinary.handlerCredentials).toEqual([true]);
    expect(ordinary.served).toEqual(stable.served);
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

function checksOf(
  result: Awaited<ReturnType<typeof run>>,
): InitialArgumentAdmissionRecord | undefined {
  return result.recording?.snapshot?.sharedState?.initialArgumentAdmission;
}

it.each(['classic', 'dynamic-grouped'] as const)(
  'records addressed, host-acknowledged checks with duplicate provider IDs in %s',
  async (mode) => {
    const result = await run('duplicate-id', true, mode, 'plain', true);
    const row = result.submitted!;
    expect(result.owner.count()).toBe(2);
    const checks = checksOf(result);
    expect(checks?.rows).toHaveLength(2);
    const occurrences = checks?.rows.map((entry) => entry.callOccurrenceKey.join('.'));
    expect(occurrences).toEqual(result.nativeMarks);
    expect(new Set(occurrences).size).toBe(2);
    expect(checks?.rows[1]).toEqual({
      status: 'admitted',
      runId: row.runId,
      runtimeStageId: row.runtimeStageId,
      callOccurrenceKey: row.callOccurrenceKey,
      sourceId: 'table-lookup',
      argument: 'field',
      revision: 'r1',
      value: row.value,
      allowed: row.allowed,
      digest: createHash('sha256').update(JSON.stringify(row)).digest('hex'),
    });
    expect(checksOf(await run(undefined, false, mode, 'plain', true))).toBeUndefined();
  },
);

it.each([
  ['source-throw', 'source-unavailable', undefined],
  ['oversized', 'source-unavailable', undefined],
  ['denied', 'not-in-set', 'r1'],
  ['permission', 'permission', undefined],
  ['missing-ack', 'ack-missing', 'r1'],
  ['uncertain-ack', 'ack-missing', 'r1'],
  ['identity-before-credential-send', 'identity-changed', 'r1'],
  ['masked-revision', 'record-withheld', undefined],
  ['resume', 'resumed-call', undefined],
] as const)('records only a served reason for %s', async (fault, reason, revision) => {
  const result = await run(fault, true, 'classic', 'plain', true);
  const checks = checksOf(result);
  expect(checks?.rows).toHaveLength(1);
  expect(checks?.rows[0]).toMatchObject({ status: 'refused', reason, sourceId: 'table-lookup' });
  expect(checks?.rows[0]).not.toHaveProperty('allowed');
  expect(checks?.rows[0]).not.toHaveProperty('value');
  if (revision === undefined) expect(checks?.rows[0]).not.toHaveProperty('revision');
  else expect(checks?.rows[0]).toHaveProperty('revision', revision);
  expect(JSON.stringify(result.recording)).not.toContain(privateValue);
});

it('omits the whole check when the existing recording selector withholds it', async () => {
  const result = await run('redacted', true, 'classic', 'plain', true);
  expect(checksOf(result)).toBeUndefined();
  expect(JSON.stringify(result.recording)).not.toContain(privateValue);
  expect(result.admissionCalls).toBe(0);
});

it('marks the retained prefix partial without limiting host-acknowledged entry', async () => {
  const result = await run('record-cap', true, 'classic', 'plain', true);
  expect(result.owner.count()).toBe(65);
  expect(result.entries).toHaveLength(65);
  const checks = checksOf(result);
  expect(checks?.partial).toBe(true);
  expect(checks?.rows.map((row) => row.callOccurrenceKey.join('.'))).toEqual(
    result.nativeMarks.slice(0, 64),
  );
});

it.each(['classic', 'dynamic-grouped'] as const)(
  'keeps the original admission in its own recording through a stricter %s resume',
  async (mode) => {
    const result = await run('resume-after-admission', true, mode, 'plain', true);
    expect(result.owner.count()).toBe(1);
    expect(result.entries).toHaveLength(1);
    expect(checksOf(result)?.rows).toMatchObject([{ status: 'refused', reason: 'resumed-call' }]);
    expect(JSON.stringify(result.recording)).not.toContain(privateValue);
  },
);
