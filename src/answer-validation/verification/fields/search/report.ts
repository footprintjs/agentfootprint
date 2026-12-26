import { copyJson, readOwnList } from '../../../../lib/boundedJson.js';
import { readCallOccurrenceKey } from '../../../../lib/callOccurrence.js';
import { sha256Hex } from '../../../../lib/sha256.js';
import { stableJson } from '../../../../lib/stableJson.js';
import { candidateAt } from '../../../paths.js';
import type {
  AnswerCheck,
  AnswerValidationReport,
  ResolvedAnswerValidation,
} from '../../../types.js';
import { verificationBindings } from '../../pin.js';
import { projectionOf } from '../enrollment.js';
import type { SearchEvidence } from './run.js';
import type { DeclaredCoverage } from '../../../../semantics/coverage/types.js';
import type { readTime as compareReadTime } from './readTime.js';
import { reportedGap } from './gaps.js';
import { searchLimit, spoiledMatch } from './relation.js';

type SearchCoverage = NonNullable<AnswerValidationReport['searchCoverage']>;
type FieldReport = SearchCoverage['fields'][number];

function rowDigest(row: unknown) {
  const encoded = stableJson(row);
  return encoded && sha256Hex(encoded);
}

function digest(
  rowHash: string,
  index: number,
  fields: readonly FieldReport[],
  checks: readonly AnswerCheck[],
  candidate: string | undefined,
) {
  const decisions = fields.map(({ checkIndex }) => {
    const check = checks[checkIndex];
    return check && [check.id, check.path, check.disposition, check.reason];
  });
  // Earlier drafts could bind a conflicting identity by row order or erase a gap.
  // Preserve their original events without giving them new support on replay.
  const encoded = stableJson(['search-status-v5', rowHash, index, fields, decisions, candidate]);
  return encoded && rowHash + '.' + sha256Hex(encoded);
}

/** An authenticated delivery can recheck the field links without the raw
 * ledger. The standing fold additionally verifies the recorded row itself. */
export function matchesSearchBinding(report: AnswerValidationReport, row?: object) {
  const info = report.searchCoverage;
  if (!info || !report.candidateDigest || !Array.isArray(report.checks)) return false;
  const { coverageIndex, fields, bindingDigest } = info;
  if (
    !Number.isSafeInteger(coverageIndex) ||
    coverageIndex < 0 ||
    !Array.isArray(fields) ||
    !fields.length ||
    fields.length > 32 ||
    typeof bindingDigest !== 'string' ||
    !/^[a-f0-9]{64}\.[a-f0-9]{64}$/u.test(bindingDigest)
  )
    return false;
  const hash = row ? rowDigest(row) : bindingDigest.slice(0, 64);
  return (
    !!hash &&
    bindingDigest === digest(hash, coverageIndex, fields, report.checks, report.candidateDigest)
  );
}

/** Field support is the intersection of a scalar match and coverage.
 * Preserve failed comparisons and independent direct readings. */
export function checkSearchFields(
  config: ResolvedAnswerValidation,
  checks: AnswerCheck[],
  candidate: unknown,
  candidateDigest: string | undefined,
  readTime: typeof compareReadTime | undefined,
  evidence?: SearchEvidence,
): SearchCoverage | null | undefined {
  const plan = projectionOf(config.validate);
  if (!plan?.searches) return;
  const slots = verificationBindings(config);
  const fields: FieldReport[] = [];
  for (const field of plan.searches) {
    const path = '/' + field.key;
    const id = slots?.find((slot) => slot.path === path && slot.id.startsWith(field.key + ':'))?.id;
    if (!id) continue;
    const checkIndex = checks.findIndex((c) => c.id === id && c.path === path);
    const check = checks[checkIndex];
    if (!check) continue;
    // A failed grant or disagreement still belongs to this call. Do not
    // fall back to a tool's own, potentially private gap descriptions.
    if (check.disposition !== 'checked-pass') {
      fields.push(Object.freeze({ checkIndex }));
      continue;
    }
    const limit = searchLimit(
      readTime,
      field,
      candidateAt(candidate, path),
      evidence?.row,
      evidence?.declaration,
      evidence?.status,
    );
    if (limit?.reason)
      checks[checkIndex] = Object.freeze({
        id,
        path,
        disposition: 'unreachable',
        reason: limit.reason,
      });
    const { missing, unplaced } = limit ?? {};
    fields.push(
      Object.freeze({
        checkIndex,
        ...(missing?.length && { missing: Object.freeze(missing) }),
        ...(unplaced && { unplaced }),
      }),
    );
  }
  if (!evidence || !fields.length) return null;
  const hash = rowDigest(evidence.row);
  const bindingDigest = hash && digest(hash, evidence.index, fields, checks, candidateDigest);
  if (!bindingDigest) return null;
  return Object.freeze({
    coverageIndex: evidence.index,
    fields: Object.freeze(fields),
    bindingDigest,
  });
}

/** Retain a single native row's exception only while its exact scope and
 * linked comparisons survive. No tool IDs, field names or tool words copied. */
export function retainedSearch(report: unknown, rows: unknown) {
  if (!report || typeof report !== 'object' || !Object.hasOwn(report, 'searchCoverage')) return;
  try {
    const retained = copyJson(report, 1024 * 1024, true) as AnswerValidationReport;
    const { searchCoverage: info, checks, status, unreachable, failed } = retained;
    if (!info || !Array.isArray(rows) || !Number.isSafeInteger(info.coverageIndex)) return;
    const { coverageIndex, fields } = info;
    const row = copyJson(
      Object.getOwnPropertyDescriptor(rows, String(coverageIndex))?.value,
      128 * 1024,
      true,
    ) as DeclaredCoverage;
    const address = readCallOccurrenceKey(row);
    const list = readOwnList(rows, 10000);
    if (
      typeof address !== 'string' ||
      !list ||
      list.unread ||
      list.entries.some(
        (other, i) =>
          i !== coverageIndex &&
          other &&
          typeof other === 'object' &&
          readCallOccurrenceKey(other) === address,
      ) ||
      !matchesSearchBinding(retained, row)
    )
      return;
    const supported =
      status === 'passed' &&
      unreachable === 0 &&
      failed === 0 &&
      fields.every((f) => checks[f.checkIndex]?.disposition === 'checked-pass' && !f.unplaced);
    // Earlier trials bound the exact row but only compared population gaps.
    // A faithful recording can still contain an unsupported decision.
    if (supported && (row.kind !== 'ledger' || reportedGap(row) || spoiledMatch(row))) return;
    const missing = fields.flatMap((field) => field.missing ?? []);
    return { coverageIndex, supported, missing };
  } catch {
    return;
  }
}
