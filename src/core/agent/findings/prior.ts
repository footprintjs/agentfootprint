/** Only positions and native addresses cross the question boundary. Original declarations are never
 * rewritten. The consistency stamp detects detached rows, not an untrusted host.
 */
import type { LLMMessage } from '../../../provider-contract/types.js';
import {
  readCallOccurrenceKey,
  storedCallOccurrenceField,
  type CallOccurrenceKey,
} from '../../../lib/callOccurrence.js';
import { canonicalForm, normalizeToken } from '../../../lib/normalize.js';
import { copyJson } from '../../../lib/boundedJson.js';
import { sha256Hex } from '../../../lib/sha256.js';
import { stableJson } from '../../../lib/stableJson.js';
import type { AgentState } from '../types.js';
import type { AgentRunCheckpoint } from '../../runCheckpointTypes.js';
import type { FindingsLedger, StandingRow } from './types.js';
import { disputedPart, timeOnlyRevision } from './revision.js';

interface Cut {
  readonly index: number;
  readonly assertions?: readonly number[];
  readonly line?: true;
  readonly settles?: true;
}

interface Positions {
  readonly through: number;
  readonly unknownThrough: number;
  readonly cuts: readonly Cut[];
  /** A known non-lexical retry must survive a crash without simulating missing flags. */
  readonly retry?: 'time' | 'other';
  /** Native result addresses present when the draft failed. No provider IDs. */
  readonly origins?: readonly CallOccurrenceKey[];
}

export interface FindingsDisputes extends Positions {
  readonly binding: string;
}

const maximum = 65_536;
function stamp(rows: FindingsLedger, positions: Positions): FindingsDisputes {
  // Scripts can retire text between turns. Only the immutable declaration
  // and annotation rows used for this DATA view participate in this binding.
  const records = rows
    .slice(0, positions.through)
    .map((row) =>
      row.kind === 'standing' ||
      row.kind === 'basis' ||
      row.kind === 'contingent' ||
      row.kind === 'unsettled-by-absence'
        ? row
        : null,
    );
  const text = stableJson([records, positions]);
  if (!text || records.length !== positions.through)
    throw new TypeError('Detached findings disputes.');
  return { ...positions, binding: sha256Hex(text) };
}

function admitted(rows: FindingsLedger, value: unknown): FindingsDisputes {
  const data = copyJson(value, maximum, false) as FindingsDisputes;
  const { binding, ...positions } = data;
  if (
    !Number.isSafeInteger(data.through) ||
    data.through < 0 ||
    data.through > rows.length ||
    !Number.isSafeInteger(data.unknownThrough) ||
    data.unknownThrough < 0 ||
    data.unknownThrough > data.through ||
    !Array.isArray(data.cuts) ||
    stamp(rows, positions).binding !== binding
  )
    throw new TypeError('Detached findings disputes.');
  return data;
}

function nonLexical(
  rows: FindingsLedger,
  saved: FindingsDisputes | undefined,
  retry: 'time' | 'other',
) {
  if (saved?.retry === retry) return saved;
  const { through = 0, unknownThrough = 0, cuts = [] } = saved ?? {};
  return stamp(rows, { through, unknownThrough, cuts, retry });
}

/** Never use provider IDs or optional model basis declarations to infer age. */
function originsAtRejection(messages: readonly LLMMessage[], rows: FindingsLedger) {
  const addresses = new Map<string, CallOccurrenceKey>();
  function record(item: object) {
    const saved = storedCallOccurrenceField(item).callOccurrenceKey;
    if (saved) addresses.set(saved.join('.'), saved);
    if (addresses.size > 1024) throw new Error('Unbounded findings origins.');
  }
  for (const message of messages) if (message.role === 'tool') record(message);
  for (const row of rows) if (row.kind === 'standing' || row.kind === 'basis') record(row);
  return [...addresses.values()];
}

/** Capture only the rows that already existed at the rejection. A later
 * measurement can use the same spelling, even for the same predicate.
 * Unknown flags retire just the prefix, never a future declaration. */
export function rememberDisputes(
  ledger: FindingsLedger,
  carrier: unknown,
  prior?: FindingsDisputes,
  boundary?: readonly LLMMessage[] | 'refresh',
): FindingsDisputes {
  // Keep an unprojectable ledger on the history path. An unreadable prefix
  // can never supply context, even if a later host can read it again.
  const through = ledger.length;
  let rows: FindingsLedger;
  let saved: FindingsDisputes | undefined;
  try {
    rows = copyJson(ledger, 8_388_608, false) as FindingsLedger;
    saved = prior && admitted(rows, prior);
  } catch {
    // No valid digest can be produced from damaged input. Both wire and
    // replay then withhold the projection, and resumption refuses it.
    return { through, unknownThrough: through, cuts: [], binding: '' };
  }
  if (timeOnlyRevision(carrier)) return nonLexical(rows, saved, 'time');
  try {
    const hit = disputedPart({ unsupported: carrier });
    const cuts = new Map(saved?.cuts.map((cut) => [cut.index, cut]));
    const unknownThrough = saved?.unknownThrough ?? 0;
    // A correction may itself declare a standing on one of the original
    // results. Include those late notes, including the final answer's, but
    // not declarations about a genuinely new tool occurrence.
    const refresh = boundary === 'refresh';
    const from = refresh && saved ? saved.through : unknownThrough;
    const origins = refresh ? saved?.origins : boundary && originsAtRejection(boundary, rows);
    const before = origins && new Set(origins.map((key) => key.join('.')));
    for (let index = from; index < through; index++) {
      const row = rows[index];
      if (refresh && before) {
        const occurrence = readCallOccurrenceKey(row);
        if (occurrence && !before.has(occurrence)) continue;
      }
      if (row.kind === 'standing') {
        const old = cuts.get(index);
        const omitted = new Set(old?.assertions);
        row.assertions.forEach((assertion, i) => {
          const { subject, predicate, value, stratum } = assertion;
          if (hit({ subject, predicate, value, stratum })) omitted.add(i);
        });
        const line = old?.line || hit(row.line);
        const settles = old?.settles || hit(row.settles);
        if (omitted.size || line || settles)
          cuts.set(index, {
            index,
            assertions: [...omitted],
            ...(line && { line: true }),
            ...(settles && { settles: true }),
          });
      } else if (
        (row.kind === 'basis' && hit(row.proposition)) ||
        ((row.kind === 'contingent' || row.kind === 'unsettled-by-absence') && hit(row))
      ) {
        cuts.set(index, { index });
      }
    }
    const mask = stamp(rows, {
      through,
      unknownThrough,
      cuts: [...cuts.values()],
      ...(origins && { origins }),
    });
    return copyJson(mask, maximum, false) as FindingsDisputes;
  } catch {
    return stamp(rows, { through, unknownThrough: through, cuts: [] });
  }
}

/** A checkpoint may predate the durable mask. Use only validated private
 * flags. A spent repair without them cannot identify a supported sibling. */
export function priorDisputes(cp: AgentRunCheckpoint): FindingsDisputes | undefined {
  const slot = Object.getOwnPropertyDescriptor(cp, 'findingsDisputes');
  const companion = Object.getOwnPropertyDescriptor(cp, 'findingsDisputeBinding');
  if ('findingsDisputes' in cp || 'findingsDisputeBinding' in cp) {
    try {
      if (
        !slot?.enumerable ||
        !('value' in slot) ||
        !companion?.enumerable ||
        !('value' in companion)
      )
        throw new Error();
      const rows = copyJson(cp.findingsLedger ?? [], 8_388_608, false) as FindingsLedger;
      const restored = admitted(rows, slot.value);
      if (companion.value !== runStamp(cp.runId, restored)) throw new Error();
      return restored;
    } catch {
      throw new TypeError('Invalid checkpoint findingsDisputes.');
    }
  }
  if (cp.evidenceRecovery && cp.findingsLedger?.length)
    return rememberDisputes(cp.findingsLedger, cp.evidenceRecovery.findingsReview);
  return undefined;
}

function runStamp(runId: string, mask: FindingsDisputes) {
  return sha256Hex(JSON.stringify([runId, mask.binding]));
}

export function savedDisputes(mask: FindingsDisputes | undefined, runId: string) {
  return mask
    ? { findingsDisputes: structuredClone(mask), findingsDisputeBinding: runStamp(runId, mask) }
    : {};
}

export function checkpointDisputes(state: Partial<AgentState> | undefined, runId: string) {
  let mask = state?.findingsDisputes;
  const ledger = state?.findingsLedger ?? [];
  if (
    !ledger.length &&
    (!state?.evidenceRevisionSpent || (state.findingsLayout === undefined && !mask))
  )
    return {};
  if (state?.evidenceRevisionSpent) {
    // Schema and citation retries also spend the latch. A known non-lexical
    // retry must not turn into a lost lexical check at the next restore.
    if (!state.evidenceUnsupported) {
      // Only a findings-enabled leg would have restored lexical flags.
      // A results-only interruption cannot establish a non-lexical retry.
      if (state.findingsLayout !== undefined) mask = nonLexical(ledger, mask, 'other');
    } else if (!mask || ledger.length > mask.through)
      mask = rememberDisputes(ledger, state.evidenceUnsupported, mask, 'refresh');
  }
  // A terminal flag has its own observation boundary. It can reject a
  // different value after the repair or be the only check when no retry
  // was available. An empty time-only refusal has no lexical flags.
  const terminal = state?.unsupportedValues;
  if (terminal?.values.length) mask = rememberDisputes(ledger, terminal, mask);
  return savedDisputes(mask, runId);
}

/** Fold only after omission. Otherwise conflicts would repeat the old value.
 * Keep empty standings in the fold so a superseded row never becomes current. */
export function reviewedRows(rows: FindingsLedger, value: unknown) {
  const mask = admitted(rows, value);
  const cuts = new Map(mask.cuts.map((cut) => [cut.index, cut]));
  const withheld = new Map<StandingRow, number>();
  const hidden = new Set<object>();
  const disputed = new Set<string>();
  const annotations = new Set<string>();
  const unresolved = new Set<string>();
  // A restatement about the same native read is still the old note.
  // A different read, even with an identical public ID, starts fresh.
  const key = (row: StandingRow, i: number) => {
    const { subject, predicate, value } = row.assertions[i];
    const spelling =
      typeof value === 'number' || typeof value === 'string'
        ? canonicalForm(normalizeToken(String(value)))
        : value;
    const key = stableJson([readCallOccurrenceKey(row), subject, predicate, spelling]);
    if (!key) throw new TypeError('Unreadable findings assertion.');
    return key;
  };
  for (const cut of mask.cuts) {
    const row = rows[cut.index];
    if (row.kind === 'standing') {
      for (const index of cut.assertions ?? []) disputed.add(key(row, index));
      const occurrence = readCallOccurrenceKey(row);
      if (cut.line) annotations.add(JSON.stringify([occurrence, row.line]));
      if (cut.settles) annotations.add(JSON.stringify([occurrence, row.settles]));
    }
  }
  const ledger = rows.map((row, index) => {
    const cut = cuts.get(index);
    const occurrence = readCallOccurrenceKey(row);
    if (index < mask.unknownThrough || (occurrence && unresolved.has(occurrence))) {
      if (occurrence) unresolved.add(occurrence);
      const hiddenRow = row.kind === 'standing' ? { ...row, assertions: [] } : row;
      hidden.add(hiddenRow);
      return hiddenRow;
    }
    if (row.kind !== 'standing') {
      if (cut) hidden.add(row);
      return row;
    }
    const omitted = new Set(cut?.assertions);
    if (disputed.size)
      row.assertions.forEach((_, i) => {
        if (disputed.has(key(row, i))) omitted.add(i);
      });
    const { line, settles, ...rest } = row;
    const omitLine =
      cut?.line || (line !== undefined && annotations.has(JSON.stringify([occurrence, line])));
    const omitSettles =
      cut?.settles ||
      (settles !== undefined && annotations.has(JSON.stringify([occurrence, settles])));
    if (!omitLine && !omitSettles && !omitted.size) return row;
    const kept = {
      ...rest,
      assertions: row.assertions.filter((_, i) => !omitted.has(i)),
      ...(!omitLine && line !== undefined && { line }),
      ...(!omitSettles && settles !== undefined && { settles }),
    };
    if (omitted.size) withheld.set(kept, omitted.size);
    return kept;
  });
  return { ledger, withheld, hidden, unknown: mask.unknownThrough > 0 };
}
