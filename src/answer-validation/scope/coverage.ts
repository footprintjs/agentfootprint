import { copyJson } from '../../lib/boundedJson.js';
import { sha256Hex } from '../../lib/sha256.js';
import { isPlaceholder } from '../../redaction/marker.js';
import type { RequestedFacts } from '../requestedFacts/types.js';
import { creditOf, periodOnly, type AdmittedCheck } from './comparison.js';
import { comparisonSource } from './origin.js';

const maximum = 128;
interface PathReceipt {
  /** A compared path lives only on its original row. Never copy that
   * address around a path-specific redaction policy. */
  readonly positions?: readonly number[];
  readonly unchecked?: true;
  /** Missing for a value that was never compared. */
  readonly checkIndex?: number;
}

/** Paths only. An incomplete inventory can never establish the whole draft. */
export interface DraftComparisons {
  readonly subject: 'draft';
  /** Search comparisons depend on the retained field-level coverage. */
  readonly search?: true;
  readonly paths: readonly PathReceipt[];
  readonly truncated: boolean;
  readonly digest: string;
}

// Bind the exact role of each credited row without depending on unrelated
// diagnostic rows. A digest detects accidental edits, not a forged recording.
function binding(
  paths: readonly PathReceipt[],
  checks: readonly AdmittedCheck[],
  digest: string,
  mode: unknown,
  requested: boolean,
  count: number,
  search?: string,
) {
  return sha256Hex(
    JSON.stringify([
      digest,
      mode,
      requested,
      count,
      ...(search ? [search] : []),
      paths.map(({ positions, checkIndex, unchecked }) => {
        const row = checkIndex === undefined ? undefined : checks[checkIndex];
        return [
          positions,
          unchecked,
          checkIndex,
          row?.id,
          row?.path,
          row?.reason,
          row?.comparison?.basis,
          row?.comparison?.shows,
          row?.comparison?.whole,
        ];
      }),
    ]),
  );
}

export function draftComparisons(
  candidate: unknown,
  checks: readonly AdmittedCheck[],
  digest: string,
  requested: RequestedFacts | undefined,
  mode: string,
  count: number,
  hasRequest: boolean,
  search?: string,
): DraftComparisons {
  const paths: PathReceipt[] = [];
  let truncated = false;
  const byPath = new Map<string, number[]>();
  checks.forEach((row, i) => {
    if (periodOnly(row.id, requested) || !row.path || !creditOf(row, row.path)) return;
    const indices = byPath.get(row.path) ?? [];
    indices.push(i);
    byPath.set(row.path, indices);
  });
  function walk(value: unknown, path: string, positions: number[], inherited?: number): void {
    if (path.length > 256 || paths.length >= maximum) {
      truncated = true;
      return;
    }
    const container = value !== null && typeof value === 'object';
    let checkIndex = inherited;
    for (const i of byPath.get(path) ?? []) {
      const credit = creditOf(checks[i], path, container);
      if (
        credit &&
        (checkIndex === undefined ||
          (credit === 'support' && checks[checkIndex].comparison?.shows !== 'support'))
      )
        checkIndex = i;
    }
    if (container) {
      const keys = Object.keys(value);
      if (keys.length) {
        for (const [i, key] of keys.entries()) {
          walk(
            (value as Record<string, unknown>)[key],
            path + '/' + key.replace(/~/gu, '~0').replace(/\//gu, '~1'),
            [...positions, i],
            checkIndex,
          );
          if (truncated) break;
        }
        return;
      }
    }
    // Keys originate with the model. Store only ordinal positions so that
    // masking a check path never leaves another copy in the inventory.
    if (checkIndex === undefined) {
      paths.push(Object.freeze({ positions: Object.freeze(positions), unchecked: true as const }));
      return;
    }
    const descendant = path !== checks[checkIndex].path;
    paths.push(
      Object.freeze({ checkIndex, ...(descendant && { positions: Object.freeze(positions) }) }),
    );
  }
  walk(candidate, '', []);
  return Object.freeze({
    subject: 'draft',
    ...(search && { search: true as const }),
    paths: Object.freeze(paths),
    truncated,
    digest: binding(paths, checks, digest, mode, hasRequest, count, search),
  });
}

function own(value: unknown, key: string | number): unknown {
  return value && typeof value === 'object'
    ? Object.getOwnPropertyDescriptor(value, key)?.value
    : undefined;
}

/** Recheck retained references rather than trusting an old pass flag. */
export function draftCredit(report: unknown) {
  try {
    const count = own(report, 'checked');
    const saved = own(report, 'comparisons');
    const rows = own(report, 'checks');
    const digest = own(report, 'candidateDigest');
    if (
      !saved ||
      typeof count !== 'number' ||
      !Number.isSafeInteger(count) ||
      count < 1 ||
      !Array.isArray(rows) ||
      typeof digest !== 'string' ||
      !/^sha-256:[a-f0-9]{64}$/u.test(digest) ||
      own(report, 'status') !== 'passed' ||
      own(report, 'schemaAccepted') !== true ||
      own(report, 'failed') !== 0 ||
      own(report, 'unreachable') !== 0 ||
      (own(report, 'mode') !== 'observe' && own(report, 'mode') !== 'enforce')
    )
      return;
    const {
      subject,
      paths,
      truncated,
      digest: seal,
    } = copyJson(saved, 256 * 1024, false) as DraftComparisons;
    if (
      subject !== 'draft' ||
      truncated !== false ||
      !Array.isArray(paths) ||
      !paths.length ||
      paths.length > maximum
    )
      return;
    const checked: AdmittedCheck[] = [];
    let every: 'support' | 'no-disagreement' = 'support';
    for (const entry of paths as readonly PathReceipt[]) {
      const { checkIndex, positions } = entry;
      if (
        entry.unchecked !== undefined ||
        Object.keys(entry).some((k) => k !== 'checkIndex' && k !== 'positions') ||
        (positions !== undefined &&
          (!Array.isArray(positions) ||
            !positions.length ||
            positions.some((i) => !Number.isSafeInteger(i) || i < 0))) ||
        checkIndex === undefined ||
        !Number.isSafeInteger(checkIndex) ||
        checkIndex < 0 ||
        checkIndex >= rows.length
      )
        return;
      const row = copyJson(own(rows, checkIndex), 8192, false) as AdmittedCheck;
      if (!row?.path || isPlaceholder(row.reason)) return;
      const credit = creditOf(row, row.path, positions !== undefined);
      if (
        !credit ||
        (row.comparison?.basis === 'field' &&
          !comparisonSource(own(report, 'toolFieldSource'), row.reason, row.id))
      )
        return;
      if (credit !== 'support') every = 'no-disagreement';
      checked[checkIndex] = row;
    }
    const search = own(own(report, 'searchCoverage'), 'bindingDigest');
    if (
      (search !== undefined && typeof search !== 'string') ||
      (typeof search === 'string') !== (own(saved, 'search') === true)
    )
      return;
    return binding(
      paths,
      checked,
      digest,
      own(report, 'mode'),
      own(report, 'requestedFacts') !== undefined,
      count,
      search,
    ) === seal
      ? every
      : undefined;
  } catch {
    // Missing, masked or malformed comparisons can supply no credit.
    return;
  }
}
