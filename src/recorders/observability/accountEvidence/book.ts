import { utf8Length } from '../../../lib/utf8.js';
import { toWireJson } from '../../../lib/wireJson.js';
import { copyJson, jsonBytes } from '../../../lib/boundedJson.js';
import { sha256Hex } from '../../../lib/sha256.js';
import {
  eventFields,
  snapshotFields,
  EVIDENCE_VERSION,
  MAX_BYTES,
  MAX_EVENTS,
  MAX_EXPANDED_BYTES,
  type AccountEventFact,
  type AccountFieldSnapshot,
} from './fields.js';

/** One group per consecutive stage and session. Every index is one event,
 * even if its content duplicates a previous event in this or another group. */
type Group = readonly [stage: string, session: string | null, facts: readonly number[]];
interface EvidenceBody extends AccountFieldSnapshot {
  readonly version: typeof EVIDENCE_VERSION;
  /** Named event owner, separate from the executor ID on the snapshot. */
  readonly ownerRunId: string;
  readonly groups: readonly Group[];
  readonly facts: readonly AccountEventFact[];
  readonly count: number;
}

export interface AccountEvidence extends EvidenceBody {
  readonly digest: string;
}

/** Internal consistency only. The artifact reader must separately verify origin and ownership. */
export function digestOf(body: EvidenceBody): string {
  return sha256Hex(toWireJson(body));
}

class Facts {
  private readonly ids = new Map<string, number>();
  private readonly entries: AccountEventFact[] = [];

  add(row: AccountEventFact): { id: number; bytes: number; added: number } {
    const detached = copyJson(row, MAX_BYTES, true, 56) as AccountEventFact;
    const key = toWireJson(detached);
    const bytes = utf8Length(key);
    const found = this.ids.get(key);
    if (found !== undefined) return { id: found, bytes, added: 0 };
    const id = this.entries.length;
    this.ids.set(key, id);
    this.entries.push(detached);
    return { id, bytes, added: bytes + 1 };
  }

  finish(): readonly AccountEventFact[] {
    return Object.freeze(this.entries.slice());
  }
}

/** The subscription supplies each admitted event exactly once. Abandon the
 * whole index on overflow. A truncated prefix would misstate the outcome. */
export class EvidenceBook {
  private owner?: string;
  private count = 0;
  private readonly groups: [string, string | null, number[]][] = [];
  private readonly facts = new Facts();
  private remaining = MAX_BYTES;
  private expanded = MAX_EXPANDED_BYTES;

  accept(event: unknown): void {
    if (this.count >= MAX_EVENTS) throw new Error('Event count limit.');
    const { stage, fact } = eventFields(event);
    const { runId, sessionId, runtimeStageId } = stage;
    if (
      typeof runId !== 'string' ||
      !runId ||
      runId.length > 4096 ||
      typeof runtimeStageId !== 'string' ||
      runtimeStageId.length > MAX_BYTES ||
      (sessionId !== undefined && (typeof sessionId !== 'string' || sessionId.length > MAX_BYTES))
    )
      throw new Error('Missing event address.');
    this.owner ??= runId;
    if (this.owner !== runId) throw new Error('Multiple event owners.');
    const session = sessionId ?? null;
    let group = this.groups.at(-1);
    if (group?.[0] !== runtimeStageId || group[1] !== session) {
      group = [runtimeStageId, session, []];
      this.remaining -= jsonBytes(group) + 1;
      this.groups.push(group);
    }
    const row = this.facts.add(fact);
    this.remaining -= row.added + 6;
    // Charge the full envelope for every event, irrespective of sharing.
    this.expanded -= jsonBytes(stage) + row.bytes + 32;
    if (this.remaining < 0 || this.expanded < 0) throw new Error('Account size limit.');
    group[2].push(row.id);
    this.count++;
  }

  finish(snapshot: unknown, archive?: 'held-history'): AccountEvidence {
    const projected = snapshotFields(snapshot, archive);
    const ownerRunId = this.owner;
    if (typeof ownerRunId !== 'string') throw new Error('Missing event owner.');
    const body: EvidenceBody = {
      version: EVIDENCE_VERSION,
      ownerRunId,
      ...projected,
      groups: Object.freeze(
        this.groups.map(([stage, session, refs]) =>
          Object.freeze([stage, session, Object.freeze(refs.slice())] as const),
        ),
      ),
      facts: this.facts.finish(),
      count: this.count,
    };
    if (this.expanded < jsonBytes(projected) + 32 || jsonBytes(body) > MAX_BYTES - 96)
      throw new Error('Account state exceeds limit.');
    return Object.freeze({ ...body, digest: digestOf(body) });
  }
}
