import { copyJson, jsonBytes } from '../../lib/boundedJson.js';
import { sha256Hex } from '../../lib/sha256.js';
import { isPlaceholder } from '../../redaction/marker.js';
import type { RequestedFacts } from '../requestedFacts/types.js';
import { creditOf, periodOnly, type AdmittedCheck } from './comparison.js';
import { comparisonSource } from './origin.js';

// A validator can raise its check limit independently of what a saved
// comparison inventory may cost a reader. Keep both sides bounded.
const version = 2;
const defaultPaths = 128;
const maximumPaths = 1024;
const maximumBytes = 256 * 1024;
interface PathReceipt {
  /** A compared path lives only on its original row. Never copy that
   * address around a path-specific redaction policy. */
  readonly positions?: readonly number[];
  readonly unchecked?: true;
  /** One whole check covers this container, including an empty one. */
  readonly container?: true;
  /** Missing for a value that was never compared. */
  readonly checkIndex?: number;
}

/** Paths only. An incomplete inventory can never establish the whole draft. */
export interface DraftComparisons {
  readonly subject: 'draft';
  readonly version: typeof version;
  readonly scopeDigest: string;
  readonly paths: readonly PathReceipt[];
  readonly truncated: boolean;
  readonly digest: string;
}

// Display labels can be omitted without withdrawing a comparison. A changed
// set of labels cannot establish a new field scope, even on a duplicate row.
export function scopeBinding(checks: readonly unknown[]) {
  const labels = [];
  for (let index = 0; index < checks.length; index++) {
    const label = own(own(checks, index), 'supportSource');
    if (typeof label === 'string' && label.length <= 32) labels.push([index, label]);
  }
  return sha256Hex(JSON.stringify(labels));
}

const sealed = ['id', 'path', 'disposition', 'reason', 'comparison', 'supportSource'];

// Every comparison can contribute to the displayed scope, even when a
// stronger check already covers its path. Keep unrelated diagnostics out.
// This detects accidental edits, not deliberately forged recordings.
function binding(
  inventory: Omit<DraftComparisons, 'digest'>,
  checks: readonly AdmittedCheck[],
  digest: string,
  mode: unknown,
  requested: boolean,
  count: number,
  search?: string,
  source?: string,
) {
  return sha256Hex(
    JSON.stringify([
      inventory.subject,
      inventory.version,
      inventory.truncated,
      inventory.scopeDigest,
      digest,
      mode,
      requested,
      count,
      search,
      source,
      inventory.paths.map(({ positions, checkIndex, unchecked, container }) => [
        positions,
        checkIndex,
        unchecked,
        container,
      ]),
      checks.flatMap((row, i) =>
        row.comparison
          ? [
              [
                i,
                row.id,
                row.path,
                row.disposition,
                row.reason,
                row.comparison.basis,
                row.comparison.shows,
                row.comparison.whole,
              ],
            ]
          : [],
      ),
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
  maxChecks = defaultPaths,
  source?: string,
): DraftComparisons {
  const maximum = Math.min(maximumPaths, Math.max(defaultPaths, maxChecks));
  // Reserve the fixed envelope and digest outside the per-entry budget.
  let remaining = maximumBytes - 256;
  const paths: PathReceipt[] = [];
  let truncated = false;
  const byPath = new Map<string, number[]>();
  const hasWeakContainer = checks.some(
    ({ comparison }) => comparison?.whole && comparison.shows === 'no-disagreement',
  );
  const supportPrefixes = new Set<string>();
  checks.forEach((row, i) => {
    if (periodOnly(row.id, requested) || !row.path || !creditOf(row, row.path)) return;
    const indices = byPath.get(row.path) ?? [];
    indices.push(i);
    byPath.set(row.path, indices);
    if (hasWeakContainer && row.comparison?.shows === 'support') {
      let prefix = row.path;
      while (prefix && !supportPrefixes.has(prefix)) {
        supportPrefixes.add(prefix);
        prefix = prefix.slice(0, prefix.lastIndexOf('/'));
      }
    }
  });
  function append(entry: PathReceipt) {
    remaining -= jsonBytes(entry) + 1;
    if (remaining < 0) truncated = true;
    else paths.push(Object.freeze(entry));
  }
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
    // Whole support cannot be improved. A weaker whole comparison only
    // needs expanding if every child might have stronger evidence.
    if (
      container &&
      (checkIndex === undefined || checks[checkIndex].comparison?.shows !== 'support')
    ) {
      const keys = Object.keys(value);
      const child = (key: string) => path + '/' + key.replace(/~/gu, '~0').replace(/\//gu, '~1');
      if (
        keys.length &&
        (checkIndex === undefined || keys.every((key) => supportPrefixes.has(child(key))))
      ) {
        for (const [i, key] of keys.entries()) {
          walk((value as Record<string, unknown>)[key], child(key), [...positions, i], checkIndex);
          if (truncated) break;
        }
        return;
      }
    }
    // Keys originate with the model. Store only ordinal positions so that
    // masking a check path never leaves another copy in the inventory.
    if (checkIndex === undefined) {
      append({ positions: Object.freeze(positions), unchecked: true });
      return;
    }
    const descendant = path !== checks[checkIndex].path;
    append({
      checkIndex,
      ...(container && { container: true as const }),
      ...(descendant && { positions: Object.freeze(positions) }),
    });
  }
  walk(candidate, '', []);
  const inventory = {
    subject: 'draft',
    version,
    scopeDigest: scopeBinding(checks),
    paths: Object.freeze(paths),
    truncated,
  } as const;
  return Object.freeze({
    ...inventory,
    digest: binding(inventory, checks, digest, mode, hasRequest, count, search, source),
  });
}

function own(value: unknown, key: string | number): unknown {
  return value && typeof value === 'object'
    ? Object.getOwnPropertyDescriptor(value, key)?.value
    : undefined;
}

/** A cut record explains lost credit. It can never establish a comparison. */
export function draftTruncated(report: unknown): boolean {
  const saved = own(report, 'comparisons');
  return own(saved, 'subject') === 'draft' && own(saved, 'truncated') === true;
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
    const inventory = copyJson(saved, maximumBytes, false) as DraftComparisons;
    const { subject, paths, truncated, digest: seal } = inventory;
    const source = own(report, 'toolFieldSource');
    // The unversioned draft format did not bind the truncation flag. A
    // pointer-length cut can occur at any size, even after one valid row.
    if (
      subject !== 'draft' ||
      inventory.version !== version ||
      typeof inventory.scopeDigest !== 'string' ||
      truncated !== false ||
      !Array.isArray(paths) ||
      !paths.length ||
      paths.length > maximumPaths ||
      (source !== undefined && typeof source !== 'string')
    )
      return;
    const checked: AdmittedCheck[] = [];
    let passed = 0;
    for (let index = 0; index < rows.length; index++) {
      const raw = own(rows, index);
      const disposition = own(raw, 'disposition');
      if (disposition === 'not-applicable') continue;
      if (disposition !== 'checked-pass') return;
      passed++;
      if (own(raw, 'comparison') === undefined) continue;
      // The seal covers these fields only. A long list of references must not use up the limit.
      const kept = sealed.map((key) => [key, own(raw, key)]).filter(([, v]) => v !== undefined);
      const row = copyJson(Object.fromEntries(kept), 8192, false) as AdmittedCheck;
      const label = own(row, 'supportSource');
      const via =
        row.comparison?.basis === 'field'
          ? comparisonSource(source, row.reason, row.id)
          : 'application';
      if (label !== undefined && !isPlaceholder(label) && label !== via) return;
      checked[index] = row;
    }
    if (passed !== count) return;
    let every: 'support' | 'no-disagreement' = 'support';
    for (const entry of paths as readonly PathReceipt[]) {
      const { checkIndex, positions, container } = entry;
      if (
        entry.unchecked !== undefined ||
        (container !== undefined && container !== true) ||
        Object.keys(entry).some(
          (k) => k !== 'checkIndex' && k !== 'positions' && k !== 'container',
        ) ||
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
      const row = checked[checkIndex];
      if (!row?.path || isPlaceholder(row.reason)) return;
      const credit = creditOf(row, row.path, container === true || positions !== undefined);
      if (
        !credit ||
        (row.comparison?.basis === 'field' && !comparisonSource(source, row.reason, row.id))
      )
        return;
      if (credit !== 'support') every = 'no-disagreement';
    }
    const search = own(own(report, 'searchCoverage'), 'bindingDigest');
    if (
      (search !== undefined && typeof search !== 'string') ||
      (typeof search === 'string') !== (own(report, 'searchEnrolled') === true)
    )
      return;
    return binding(
      inventory,
      checked,
      digest,
      own(report, 'mode'),
      own(report, 'requestedFacts') !== undefined,
      count,
      search,
      source,
    ) === seal
      ? every
      : undefined;
  } catch {
    // Missing, masked or malformed comparisons can supply no credit.
    return;
  }
}
