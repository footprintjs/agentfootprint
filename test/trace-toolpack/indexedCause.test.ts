import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { readCause, run as example } from '../../examples/features/138-indexed-recorded-cause.js';
import { deleteSqliteCommitIndex } from 'foottrace/cause';
import { describe, expect, it, vi } from 'vitest';
import { Agent, inMemoryArtifacts } from '../../src/index.js';
import { mock } from '../../src/llm-providers.js';
import {
  callTraceTool,
  indexRecordedCause,
  openIndexedCause,
  traceCauseTools,
  trustBoundaryRecorder,
  type RecordedCauseDatabase,
  type RecordedCauseInput,
  type RecordedCauseRef,
} from '../../src/doors/observe.js';

const marker = 'PRIVATE-OPERAND-DO-NOT-INDEX';
const scope = { tenant: 'a/b', principal: 'c', conversationId: 'session' };
const limits = { maxChars: 16000, maxEdges: 12, maxNodes: 10, maxDepth: 3, includeBackward: true };

async function filed(db: RecordedCauseDatabase, accountEvidence = false) {
  const store = inMemoryArtifacts();
  const get = vi.spyOn(store, 'get');
  let issued: RecordedCauseInput | undefined, ref: RecordedCauseRef | undefined;
  const attempts: string[] = [];
  const agent = Agent.create({
    provider: mock({ reply: marker }),
    model: 'mock',
    writeProvenance: 'reads-prefix',
    artifacts: {
      store,
      recordings: {
        layout: 'parts',
        packed: true,
        accountEvidence,
        trustBoundaries: () => trustBoundaryRecorder(),
        onCauseReady: async (input) => {
          issued = input;
          attempts.push((await indexRecordedCause({ ...input }, { db })).status);
          const result = await indexRecordedCause(input, { db });
          attempts.push(result.status);
          if (result.status === 'ready') ref = result.ref;
          attempts.push((await indexRecordedCause(input, { db })).status);
        },
      },
    },
  }).build();
  expect(await agent.run({ message: marker, identity: scope })).toBe(marker);
  expect(attempts).toEqual(['unknown', 'ready', 'unknown']);
  if (!issued || !ref) throw Error('Missing cause receipt');
  expect(issued.scope).toEqual(scope);
  expect(JSON.stringify({ issued, ref })).not.toContain(marker);
  const ticket = await store.head(scope, issued.ticket.ref);
  if (!ticket) throw Error('Missing index ticket');
  return { store, get, ticket, ref, issued };
}

describe('producer-issued indexed cause', () => {
  it('runs the public tutorial and preserves the incomplete standing', async () => {
    const result = await example();
    expect(result.finding.confidence).toBe('incomplete');
    expect(result.finding.backward.edges.length).toBeGreaterThan(0);
    expect(result.finding.rootCause).toBeUndefined();
  });

  it.each(['part', 'root', 'changed', 'expired', 'granted'])(
    'checks the final recording and grant before delivering the tutorial answer (%s)',
    async (when) => {
      const db = new DatabaseSync(':memory:');
      try {
        const { ticket, ref, store } = await filed(db);
        const grant = { current: true };
        const root = { ...ticket };
        const sql = vi.spyOn(db, 'prepare');
        const finalChecks: string[] = [];
        const result = await readCause({
          db,
          ref,
          recording: root.ref,
          scope,
          grant,
          store: {
            ...store,
            async head(who, key) {
              const actual = await store.head(who, key);
              const isRoot = key === root.ref;
              if (sql.mock.calls.length) {
                const phase = isRoot ? 'root' : 'part';
                finalChecks.push(phase);
                if (when === phase) grant.current = false;
                if (isRoot && when === 'changed') root.digest = 'sha-256:' + '0'.repeat(64);
                if (isRoot && when === 'expired') root.expiresAt = Date.now() - 1;
              }
              return isRoot ? root : actual;
            },
          },
        });
        expect(finalChecks).toContain('part');
        expect(finalChecks.at(-1)).toBe('root');
        if (when === 'granted') expect(result.finding.backward.edges.length).toBeGreaterThan(0);
        else expect(result).toEqual({ status: 'unavailable' });
      } finally {
        db.close();
      }
    },
  );

  it.each([true, false])(
    'reopens a real SQLite index using the exact saved receipt without recording gets (account evidence %s)',
    async (enabled) => {
      const dir = mkdtempSync(join(tmpdir(), 'af-cause-'));
      const path = join(dir, 'test.sqlite');
      let db = new DatabaseSync(path);
      try {
        let privateWrite = false;
        const wrapped: RecordedCauseDatabase = {
          exec: (sql) => db.exec(sql),
          prepare(sql) {
            const stmt = db.prepare(sql);
            return {
              run(...values) {
                if (JSON.stringify(values).includes(marker)) privateWrite = true;
                return stmt.run(...values);
              },
              get: (...values) => stmt.get(...values),
            };
          },
        };
        const { ticket, get, ref, issued } = await filed(wrapped, enabled);
        expect(privateWrite).toBe(false);
        db.close();
        db = new DatabaseSync(path);
        const query = vi.spyOn(db, 'prepare');
        const receipt = JSON.parse(JSON.stringify(ref));
        const opened = await openIndexedCause({
          db,
          ref: receipt,
          scope,
          ticket,
          permit: () => true,
        });
        if (opened.status !== 'ready') throw Error(opened.reason);
        expect(query).not.toHaveBeenCalled();
        receipt.revision = 'changed';
        const target = await opened.latestWriter('llmLatestContent');
        if (target.status !== 'ready') throw Error(target.reason);
        expect(query.mock.calls.length).toBeLessThan(ref.commits);
        const tools = traceCauseTools(opened.cause, limits);
        const raw = await callTraceTool(tools, 'root_cause', { nodeId: target.nodeId });
        for (const hidden of [issued.ticket.ref, ref.revision, ref.digest, marker, scope.tenant])
          expect(raw).not.toContain(hidden);
        const result = JSON.parse(raw);
        expect(result.finding.confidence).toBe('incomplete');
        expect(result.finding.rootCause).toBeUndefined();
        expect(result.finding.backward.edges).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              kind: 'data',
              attribution: 'per-write',
              evidence: [expect.stringMatching(/^commit:/)],
            }),
          ]),
        );
        expect(result.finding.backward.gaps).toContainEqual(
          expect.objectContaining({ code: 'not-collected' }),
        );
        for (const operation of ['attention_list', 'impact']) {
          const question = operation === 'impact' ? { nodeId: target.nodeId } : {};
          expect(
            JSON.parse(await callTraceTool(tools, operation, question)).finding.confidence,
          ).toBe('incomplete');
        }
        expect(get).not.toHaveBeenCalled();
        expect(deleteSqliteCommitIndex(db, ref)).toBe(true);
        expect((await opened.latestWriter('llmLatestContent')).status).toBe('unknown');
        const gone = JSON.parse(
          await callTraceTool(tools, 'root_cause', { nodeId: target.nodeId }),
        );
        expect(gone.finding.backward.edges).toHaveLength(0);
        expect(gone.finding.confidence).toBe('incomplete');
      } finally {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  it('pins the root, scope, revision and host limits before any SQL or grant', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      const { ticket, ref } = await filed(db);
      const permit = vi.fn(() => true),
        sql = vi.spyOn(db, 'prepare');
      const request = { db, scope, ref, ticket, permit };
      for (const changes of [
        { scope: { ...scope, tenant: 'a', principal: 'b/c' } },
        { scope: { ...scope, conversationId: 'elsewhere' } },
        { ticket: { ...ticket, digest: 'sha-256:' + '0'.repeat(64) } },
        { ticket: { ...ticket, origin: { runId: 'other' } } },
        { ticket: { ...ticket, digest: undefined } },
        { ticket: { ...ticket, bytes: ticket.bytes + 1 } },
        { ticket: { ...ticket, kind: 'recording/run' } },
        { ref: { ...ref, address: { ...ref.address, drillPath: ['child'] } } },
        { ref: { ...ref, revision: 'other' } },
        { ref: { ...ref, commits: 4097 } },
        { permit: undefined },
        { maxEdgesPerNode: 0 },
        { maxEdgesPerNode: 65 },
      ]) {
        expect((await openIndexedCause({ ...request, ...changes } as typeof request)).status).toBe(
          'unknown',
        );
      }
      expect(permit).not.toHaveBeenCalled();
      expect(sql).not.toHaveBeenCalled();
    } finally {
      db.close();
    }
  });

  it('checks access on every lookup, on field reads, and when the grant changes', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      const { ticket, ref } = await filed(db);
      let allowed = false,
        blockField = false;
      const opened = await openIndexedCause({
        db,
        ref,
        ticket,
        scope,
        permit: (req) =>
          allowed && !(blockField && req.key === 'llmLatestContent' && req.commitIdx !== undefined),
      });
      if (opened.status !== 'ready') throw Error(opened.reason);
      const sql = vi.spyOn(db, 'prepare');
      expect((await opened.latestWriter('llmLatestContent')).status).toBe('unknown');
      allowed = true;
      expect((await opened.latestWriter('llmLatestContent', AbortSignal.abort())).status).toBe(
        'unknown',
      );
      expect(sql).not.toHaveBeenCalled();
      const pending = opened.latestWriter('llmLatestContent');
      allowed = false;
      expect((await pending).status).toBe('unknown');
      allowed = true;
      const valid = await opened.latestWriter('llmLatestContent');
      if (valid.status !== 'ready') throw Error(valid.reason);
      blockField = true;
      expect((await opened.latestWriter('llmLatestContent')).status).toBe('unknown');
      const tools = traceCauseTools(opened.cause, limits);
      const refused = JSON.parse(
        await callTraceTool(tools, 'root_cause', { nodeId: valid.nodeId }),
      );
      expect(refused.finding.backward.edges).toHaveLength(0);
      expect(refused.finding.gaps).toContainEqual(
        expect.objectContaining({ code: 'not-permitted' }),
      );
    } finally {
      db.close();
    }
  });

  it('rechecks the owning scope after the final verified writer row', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      const { ticket, ref } = await filed(db);
      const grant = new AbortController();
      let reads = 0;
      const opened = await openIndexedCause({
        db: {
          exec: (sql) => db.exec(sql),
          prepare(sql) {
            // The second SELECT confirms the row after proof verification.
            if (++reads === 2) queueMicrotask(() => grant.abort());
            return db.prepare(sql);
          },
        },
        scope,
        ticket,
        ref,
        permit: (q) => !grant.signal.aborted || 'key' in q || 'commitIdx' in q,
      });
      if (opened.status !== 'ready') throw Error(opened.reason);
      expect(await opened.latestWriter('llmLatestContent')).toEqual({
        status: 'unknown',
        reason: 'unavailable',
      });
      expect(reads).toBe(2);
      expect(grant.signal.aborted).toBe(true);
    } finally {
      db.close();
    }
  });
});
