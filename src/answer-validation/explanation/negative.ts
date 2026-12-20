import type { AnswerNegativesPayload, DeliveredNegative } from '../../events/payloads.js';
import { readResultIdentity } from '../../integrity/claim-binding/capture.js';
import { copyJson } from '../../lib/boundedJson.js';
import { sha256Hex } from '../../lib/sha256.js';
import { stableJson } from '../../lib/stableJson.js';
import { isPlaceholder } from '../../redaction/marker.js';
import { candidateAt } from '../paths.js';
import type { AnswerValidationReport } from '../types.js';
import { readDelivery } from './delivered.js';

export interface RenderNegativeClaimOptions {
  /** The final report and search record for the same successfully delivered bytes. */
  readonly report: AnswerValidationReport | undefined;
  readonly negatives: AnswerNegativesPayload | undefined;
  readonly content: string | undefined;
  /** Zero-based position in the declared negatives array. */
  readonly index: number;
  /** Recheck access to this search, its scope and all text in the statement.
   * It can include quoted search terms, results and limits. */
  readonly authorize: (claim: DeliveredNegative, index: number) => boolean;
}

export interface NegativeClaimDisplay {
  /** Applies only to the claim within the stated search limits. */
  readonly badge: 'Established' | 'Not sure';
  /** Display as plain text, in full, alongside the badge. */
  readonly text: string;
}

function retainedIds(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((id) => typeof id === 'string' && !!id.trim() && !isPlaceholder(id.trim()))
  );
}

/**
 * Pair one record-composed statement with its matching negative verdict.
 * A delivered kind alone never establishes absence. Refusals, inconsistent
 * records and declined access yield neither text nor a badge.
 */
export function renderNegativeClaim({
  report: input,
  content,
  negatives,
  index,
  authorize,
}: RenderNegativeClaimOptions): NegativeClaimDisplay | undefined {
  try {
    const delivery = readDelivery(input, content);
    if (!delivery || !negatives || !Number.isSafeInteger(index) || index < 0) return;
    const { report, candidate } = delivery;
    if (report.delivery !== 'as-checked' && report.delivery !== 'recorded') return;
    const saved = copyJson(negatives, 1024 * 1024, true) as AnswerNegativesPayload;
    const field = saved.field;
    const entries = candidateAt(candidate, '/' + field);
    const claim = saved.claims[index];
    const row = saved.checks[index];
    const id = `agent:negative-claims:${field}#${index}`;
    const matches = report.checks.filter((check) => check.id === id);
    if (
      saved.delivery !== report.delivery ||
      !Array.isArray(saved.claims) ||
      !Array.isArray(saved.checks) ||
      isPlaceholder(field) ||
      isPlaceholder(row?.code) ||
      isPlaceholder(saved.version) ||
      !Array.isArray(entries) ||
      entries.length !== saved.claims.length ||
      !claim ||
      !row ||
      row.index !== index ||
      row.kind !== claim.kind ||
      row.id !== id ||
      row.path !== `${field}[${index}]` ||
      matches.length !== 1 ||
      matches[0].path !== row.path ||
      matches[0].reason !== row.code ||
      matches[0].disposition !== row.disposition ||
      claim.delivery !== 'record-composed' ||
      !claim.version ||
      claim.version !== saved.version ||
      !claim.statement.trim() ||
      isPlaceholder(claim.statement) ||
      stableJson(entries[index]) !== stableJson(claim)
    )
      return;
    const established = row.code === 'established';
    if (established) {
      if (
        row.disposition !== 'not-applicable' ||
        row.staleSince !== undefined ||
        !['none', 'not-found', 'complete'].includes(claim.kind) ||
        !retainedIds(claim.restsOn) ||
        !retainedIds(row.results) ||
        matches[0].resultOccurrencesDigest !== sha256Hex(JSON.stringify([row.id, row.results])) ||
        stableJson(row.results.map((id) => 'r' + readResultIdentity(id).ordinal)) !==
          stableJson([...new Set(claim.restsOn)]) ||
        !retainedIds(row.tools) ||
        stableJson(matches[0].tools) !== stableJson(row.tools)
      )
        return;
    } else if (
      saved.delivery !== 'recorded' ||
      (row.disposition !== 'unreachable' && row.disposition !== 'checked-fail')
    )
      return;
    if (authorize(claim, index) !== true) return;
    return { badge: established ? 'Established' : 'Not sure', text: claim.statement };
  } catch {
    return;
  }
}
