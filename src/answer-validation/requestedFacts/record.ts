import { creditOf, type AdmittedCheck } from '../scope/comparison.js';
import { copyJson } from '../../lib/boundedJson.js';
import { sha256Hex } from '../../lib/sha256.js';
import { stableJson } from '../../lib/stableJson.js';
import { isPlaceholder } from '../../redaction/marker.js';
import type { AnswerCheck } from '../types.js';
import type { RequestedFactResult, RequestedFactsReport } from './types.js';

export function blockedPath(checks: readonly AnswerCheck[], path: string) {
  return checks.some(
    (row) =>
      row.path === path &&
      (row.disposition === 'checked-fail' || row.disposition === 'unreachable'),
  );
}

/** Absence has the same scope requirements as a reading. A partial report
 * has no whole-list digest, so recheck the period role on reopen. */
export function scopedNoMatch(
  checks: readonly AnswerCheck[],
  path: string,
  check: AnswerCheck | undefined,
  time: RequestedFactResult['time'],
  timeCheckIndex: number | undefined,
) {
  if (
    check?.lookup !== 'no-match' ||
    check.disposition !== 'not-applicable' ||
    blockedPath(checks, path)
  )
    return false;
  if (time === undefined) return timeCheckIndex === undefined;
  if (time !== 'supported' || timeCheckIndex === undefined || !Number.isSafeInteger(timeCheckIndex))
    return false;
  const row = checks[timeCheckIndex];
  return (
    row?.path === path &&
    creditOf(row, path) === 'support' &&
    !!row.id &&
    row.id !== check.id &&
    !row.id.startsWith('agent:') &&
    !isPlaceholder(row.id) &&
    !isPlaceholder(row.reason)
  );
}

// Partial reports lack a whole-list digest. Bind both roles to the original
// candidate without storing additional identifiers or search terms.
export function noMatchDigest(
  item: RequestedFactResult,
  checks: readonly AnswerCheck[],
  candidateDigest: string | undefined,
): string {
  const { field, checkIndex, timeCheckIndex, time } = item;
  const idAt = (index: number | undefined) => (index === undefined ? null : checks[index]?.id);
  return sha256Hex(
    JSON.stringify([
      candidateDigest,
      field,
      checkIndex,
      idAt(checkIndex),
      time,
      timeCheckIndex,
      idAt(timeCheckIndex),
    ]),
  );
}

function data(row: unknown, key: string | number): unknown {
  return row !== null && typeof row === 'object'
    ? Object.getOwnPropertyDescriptor(row, key)?.value
    : undefined;
}

/** Bind ordered references to the exact IDs that passed at admission. Reuse
 * those rows on replay, without copying their names or explanations into a
 * second location where a recording policy might not protect them. */
export function bindingDigest(
  coverage: RequestedFactsReport,
  checks: readonly unknown[],
  candidateDigest: unknown,
): string | undefined {
  if (
    typeof candidateDigest !== 'string' ||
    !/^sha-256:[0-9a-f]{64}$/u.test(candidateDigest) ||
    coverage.status !== 'covered' ||
    (coverage.source !== 'app' && coverage.source !== 'user-confirmed') ||
    !Array.isArray(coverage.items) ||
    coverage.items.length !== coverage.count ||
    coverage.count < 1 ||
    coverage.count > 32
  )
    return;
  const ids: string[] = [];
  function passed(index: number | undefined, field?: string): boolean {
    if (index === undefined || !Number.isSafeInteger(index) || index < 0 || index >= checks.length)
      return false;
    const row = data(checks, index);
    const id = data(row, 'id');
    const path = data(row, 'path');
    if (
      typeof id !== 'string' ||
      !id ||
      id.length > 128 ||
      isPlaceholder(id) ||
      id.startsWith('agent:') ||
      data(row, 'disposition') !== 'checked-pass' ||
      typeof path !== 'string' ||
      !path.startsWith('/') ||
      path.length > 256 ||
      (field !== undefined && path !== '/' + field)
    )
      return false;
    if (field !== undefined && creditOf(row as AdmittedCheck, path) !== 'support') return false;
    ids.push(id, path);
    return true;
  }
  const names = new Set<string>();
  for (const item of coverage.items) {
    const index = item.claimIndex;
    if (
      item.status !== 'supported' ||
      typeof item.field !== 'string' ||
      !item.field ||
      item.field.length > 48 ||
      names.has(item.field) ||
      !['app', 'user', 'model'].includes(item.origin) ||
      !passed(item.checkIndex, item.field) ||
      (item.lookup !== undefined && item.lookup !== 'returned') ||
      index === undefined ||
      !Number.isSafeInteger(index) ||
      index < 0 ||
      index >= checks.length
    )
      return;
    const claim = data(checks, index);
    if (
      data(claim, 'id') !== 'agent:claims:' + item.field ||
      data(claim, 'path') !== item.field ||
      data(claim, 'disposition') !== 'not-applicable'
    )
      return;
    if (item.time !== undefined || item.timeCheckIndex !== undefined) {
      if (
        item.time !== 'supported' ||
        item.checkIndex === item.timeCheckIndex ||
        !passed(item.timeCheckIndex, item.field)
      )
        return;
    }
    names.add(item.field);
  }
  const targets = coverage.targetCheckIndices;
  if (
    targets !== undefined &&
    (!Array.isArray(targets) || targets.length !== 4 || !targets.every((index) => passed(index)))
  )
    return;
  const encoded = stableJson([candidateDigest, coverage, ids]);
  return encoded && sha256Hex(encoded);
}

/** Live and reopened assessments read the same retained projection. Only
 * bounded own data participates. The host still owns recording integrity. */
export function coversRequest(report: unknown): boolean {
  try {
    const checks = data(report, 'checks');
    if (
      !Array.isArray(checks) ||
      data(report, 'status') !== 'passed' ||
      data(report, 'schemaAccepted') !== true
    )
      return false;
    const { bindingDigest: expected, ...coverage } = copyJson(
      data(report, 'requestedFacts'),
      16384,
      false,
      6,
    ) as RequestedFactsReport;
    if (coverage.targetCheckIndices && data(report, 'toolFieldSource') !== 'served') return false;
    return (
      typeof expected === 'string' &&
      expected === bindingDigest(coverage, checks, data(report, 'candidateDigest'))
    );
  } catch {
    return false;
  }
}
