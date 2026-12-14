import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

/** Exercise each caller-selected module format against its own SQLite index. */
export function indexedCommitContracts(cause, address, log) {
  const revision = 'contract-revision';
  const answer = { runtimeStageId: 'answer#1', commitIdx: 1, key: 'answer' };
  const input = { runtimeStageId: 'seed#0', commitIdx: 0 };
  const context = () => ({ signal: new AbortController().signal });

  function indexed(check) {
    return async () => {
      const db = new DatabaseSync(':memory:');
      try {
        const scope = { address, commitLog: structuredClone(log) };
        const ref = await cause.writeSqliteCommitIndex(db, scope, revision);
        await check(db, ref, scope);
      } finally {
        db.close();
      }
    };
  }

  return {
    'foottrace/cause:writeSqliteCommitIndex': indexed(async (db, ref, scope) => {
      assert.deepEqual(ref.address, address);
      assert.equal(ref.revision, revision);
      assert.equal(ref.commits, log.length);
      assert.match(ref.digest, /^sha256:[0-9a-f]{64}$/);
      assert.equal(Object.isFrozen(ref), true);
      scope.commitLog[1].trace[0].readKeys.length = 0;
      await assert.rejects(cause.writeSqliteCommitIndex(db, scope, revision), {
        code: 'ambiguous',
      });
      const host = cause.openSqliteCommitIndex(db, ref, () => true);
      const field = await host.loadField({ address, revision, ...answer }, context());
      assert.deepEqual(field.readKeys, ['input']);
    }),
    'foottrace/cause:openSqliteCommitIndex': indexed(async (db, ref) => {
      let granted = true;
      const host = cause.openSqliteCommitIndex(db, JSON.parse(JSON.stringify(ref)), () => granted);
      const request = { address, revision, key: 'input', before: ref.commits };
      assert.deepEqual((await host.loadWriter(request, context())).writer, {
        runtimeStageId: 'rewrite#2',
        commitIdx: 2,
      });
      assert.deepEqual((await host.loadWriter({ ...request, before: 1 }, context())).writer, input);
      await assert.rejects(host.loadWriter({ ...request, revision: 'other' }, context()), {
        code: 'stale',
      });
      granted = false;
      await assert.rejects(host.loadWriter(request, context()), { code: 'not-permitted' });
    }),
    'foottrace/cause:createStoredCommitRecordGraph': indexed(async (db, ref) => {
      let scopeGranted = true;
      const host = cause.openSqliteCommitIndex(db, ref, () => true);
      const graph = cause.createStoredCommitRecordGraph({
        ...host,
        permit: (q) => scopeGranted || 'key' in q || 'commitIdx' in q,
      });
      const id = graph.nodeId(address, answer);
      const parent = graph.nodeId(address, { ...input, key: 'input' });
      const result = await cause.explain(graph, id, { includeBackward: true });
      assert.equal(result.confidence, 'incomplete');
      assert.equal(result.rootCause, undefined);
      assert.deepEqual(
        result.backward.edges.map((edge) => edge.to),
        [parent],
      );
      assert.ok(result.backward.gaps.some((gap) => gap.code === 'not-collected'));
      scopeGranted = false;
      const denied = await graph.parents(id, context());
      assert.deepEqual(denied.edges, []);
      assert.ok(denied.gaps.some((gap) => gap.code === 'not-permitted'));
    }),
  };
}
