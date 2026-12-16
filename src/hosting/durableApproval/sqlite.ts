import { lazyRequire } from '../../lib/lazyRequire.js';
import { SqliteUnavailableError } from '../../lib/sqliteUnavailable.js';
import type { SqliteDatabaseLike } from '../sqliteSessions.js';
import { checkEnvelope, envelopeOwner, readPausedRun } from '../envelope.js';
import { resolveSessionOwner } from '../sessionOwnership.js';
import type { CheckpointEnvelope } from '../types.js';
import { approvalBinding, DurableApprovalError } from './binding.js';
import type { ApprovalClaim, ApprovalDecision, SessionRow } from './types.js';

const TABLE = 'durable_approval_sessions_v1';

function openDatabase(file: string): SqliteDatabaseLike {
  if (!file.trim() || file === ':memory:' || file.startsWith('file:'))
    throw new TypeError('Durable approval storage requires a dedicated SQLite file.');
  let DatabaseSync: typeof import('node:sqlite').DatabaseSync;
  try {
    ({ DatabaseSync } = lazyRequire<typeof import('node:sqlite')>('node:sqlite'));
  } catch {
    throw new SqliteUnavailableError(process.version, 'node:sqlite is unavailable');
  }
  const db: SqliteDatabaseLike = new DatabaseSync(file);
  try {
    db.exec('PRAGMA busy_timeout=5000');
    const existing = db
      .prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'")
      .all();
    if (existing.some((row) => (row as { name?: unknown }).name !== TABLE))
      throw new TypeError('Durable approval storage requires its own SQLite file.');
    db.exec(`CREATE TABLE IF NOT EXISTS ${TABLE} (
      sessionId TEXT PRIMARY KEY, envelope TEXT NOT NULL, owner TEXT, gate TEXT,
      protected INTEGER NOT NULL DEFAULT 0, generation INTEGER NOT NULL DEFAULT 0,
      phase TEXT NOT NULL, answer INTEGER, effectKey TEXT, effectRevision TEXT, receiptId TEXT
    ) STRICT`);
    db.exec('BEGIN IMMEDIATE');
    if (
      !db
        .prepare(
          "SELECT 1 FROM pragma_table_info('durable_approval_sessions_v1') WHERE name='history'",
        )
        .get()
    )
      db.exec('ALTER TABLE durable_approval_sessions_v1 ADD COLUMN history TEXT');
    db.exec('COMMIT');
    db.exec('PRAGMA synchronous=FULL');
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function openApprovalDatabase(file: string) {
  const db = openDatabase(file);
  const select = db.prepare(`SELECT * FROM ${TABLE} WHERE sessionId=?`);
  const read = (id: string) => select.get(id) as SessionRow | undefined;
  function transact<T>(body: () => T): T {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = body();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        /* Preserve the first failure. */
      }
      throw error;
    }
  }
  const change = (sql: string, ...args: readonly unknown[]) =>
    (db.prepare(sql).run(...args) as { changes: number }).changes === 1;

  const reopenRecovery = (claim: ApprovalClaim) =>
    change(
      `UPDATE ${TABLE} SET phase='recoverable' WHERE sessionId=? AND generation=? AND phase='sent'`,
      claim.sessionId,
      claim.generation,
    );

  function assertCurrent(claim: ApprovalClaim): SessionRow {
    const row = read(claim.sessionId);
    if (
      !row ||
      row.generation !== claim.generation ||
      row.owner !== claim.userId ||
      row.gate !== claim.gate ||
      row.effectKey !== claim.effectKey
    )
      throw new DurableApprovalError();
    return row;
  }

  return {
    historyRow: read,
    envelope(id: string) {
      const row = read(id);
      return row === undefined ? undefined : checkEnvelope(JSON.parse(row.envelope), id);
    },
    closed(id: string) {
      const row = read(id);
      return row?.protected === 1 && row.phase === 'done';
    },
    claim(
      id: string,
      userId: string,
      gate: string,
      decision: ApprovalDecision,
      version: string,
      signal: AbortSignal | undefined,
    ): ApprovalClaim {
      return transact(() => {
        const row = read(id);
        const recovery = row?.phase === 'recoverable';
        const approved = Number(decision.answer.approved);
        if (
          !row ||
          row.owner !== userId ||
          row.gate !== gate ||
          row.effectRevision !== version ||
          (row.phase !== 'waiting' && !recovery) ||
          (recovery && (row.answer !== approved || !row.effectKey))
        )
          throw new DurableApprovalError();
        const effectKey =
          recovery && row.effectKey ? row.effectKey : globalThis.crypto.randomUUID();
        const generation = row.generation + 1;
        if (
          !change(
            `UPDATE ${TABLE} SET generation=?,phase=?,answer=?,effectKey=?,effectRevision=?
             WHERE sessionId=? AND generation=? AND phase=?`,
            generation,
            recovery ? 'sent' : 'claimed',
            approved,
            effectKey,
            version,
            id,
            row.generation,
            row.phase,
          )
        )
          throw new DurableApprovalError();
        return {
          sessionId: id,
          userId,
          gate,
          generation,
          effectKey,
          recovery,
          receiptId: row.receiptId,
          approved: decision.answer.approved,
          ...(signal && { signal }),
        };
      });
    },
    prepareRecovery(id: string, requestId: string) {
      return transact(() => {
        const row = read(id);
        if (
          !row?.gate ||
          !['sent', 'accepted'].includes(row.phase) ||
          (JSON.parse(row.gate) as { requestId: string }).requestId !== requestId
        )
          return false;
        return change(
          `UPDATE ${TABLE} SET phase='recoverable',generation=generation+1
                         WHERE sessionId=? AND generation=?`,
          id,
          row.generation,
        );
      });
    },
    deferRecovery: reopenRecovery,
    rejectBeforeResume(claim: ApprovalClaim) {
      if (claim.recovery) {
        reopenRecovery(claim);
        return;
      }
      change(
        `UPDATE ${TABLE} SET phase='waiting',answer=NULL,effectKey=NULL
         WHERE sessionId=? AND generation=? AND phase='claimed'`,
        claim.sessionId,
        claim.generation,
      );
    },
    sent(claim: ApprovalClaim) {
      if (
        !change(
          `UPDATE ${TABLE} SET phase='sent' WHERE sessionId=? AND generation=? AND phase='claimed'`,
          claim.sessionId,
          claim.generation,
        )
      )
        throw new DurableApprovalError();
    },
    accept(claim: ApprovalClaim, receiptId: string) {
      if (
        !change(
          `UPDATE ${TABLE} SET phase='accepted',receiptId=?
          WHERE sessionId=? AND generation=? AND phase='sent' AND (receiptId IS NULL OR receiptId=?)`,
          receiptId,
          claim.sessionId,
          claim.generation,
          receiptId,
        )
      )
        throw new DurableApprovalError();
    },
    currentGeneration(claim: ApprovalClaim) {
      const row = read(claim.sessionId);
      return row?.generation === claim.generation && row.owner === claim.userId;
    },
    assertServable(claim: ApprovalClaim) {
      if (assertCurrent(claim).phase !== 'accepted') throw new DurableApprovalError();
    },
    persist(
      id: string,
      input: CheckpointEnvelope,
      claim: ApprovalClaim | undefined,
      revision: string,
      witness?: import('./history.js').ApprovalHistoryWitness,
    ) {
      const checked = checkEnvelope(input, id);
      const next =
        checked.format === 'flowchart-v1' ? approvalBinding(readPausedRun(checked)) : undefined;
      const packed = JSON.stringify(checked);
      transact(() => {
        const row = read(id);
        const owner = resolveSessionOwner(id, row?.owner ?? undefined, envelopeOwner(checked));
        if (next && owner === undefined) throw new DurableApprovalError();
        if (claim) {
          const phase = assertCurrent(claim).phase;
          if (
            claim.sessionId !== id ||
            !['claimed', 'accepted'].includes(phase) ||
            (next && phase === 'accepted')
          )
            throw new DurableApprovalError();
        } else if (row?.protected === 1) {
          throw new DurableApprovalError();
        }
        db.prepare(
          `INSERT INTO ${TABLE}(sessionId,envelope,owner,gate,protected,phase,effectRevision)
            VALUES(?,?,?,?,?,?,?) ON CONFLICT(sessionId) DO UPDATE SET envelope=excluded.envelope,
            owner=excluded.owner,gate=excluded.gate,protected=excluded.protected,phase=excluded.phase,
            answer=NULL,history=? ,
            effectKey=CASE WHEN phase='accepted' THEN effectKey END,
            effectRevision=CASE WHEN phase='accepted' THEN effectRevision ELSE excluded.effectRevision END,
            receiptId=CASE WHEN phase='accepted' THEN receiptId END`,
        ).run(
          id,
          packed,
          owner ?? null,
          next ? JSON.stringify(next) : null,
          row?.protected === 1 || next ? 1 : 0,
          next ? 'waiting' : 'done',
          next ? revision : null,
          witness &&
            claim &&
            !next &&
            row?.phase === 'accepted' &&
            row.receiptId === witness.receiptId &&
            row.generation === witness.generation &&
            row.effectRevision === revision &&
            claim.approved &&
            !claim.signal?.aborted
            ? JSON.stringify(witness)
            : null,
        );
      });
    },
    close: () => db.close(),
  };
}
