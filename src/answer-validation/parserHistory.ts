/** Closed, value-free diagnostics for fields named by the final report. */
import { verificationBindings } from './verification/pin.js';
import type { AnswerCheck, AnswerValidationReport, ResolvedAnswerValidation } from './types.js';
import { candidateAt } from './paths.js';
import { canonicalJson } from '../lib/canonicalJson.js';
import { isPlaceholder } from '../redaction/marker.js';

type History = NonNullable<AnswerValidationReport['parserHistory']>;
type Field = History['fields'][number];
const changes = new Set<Field['change']>(['changed', 'unchanged', 'added', 'removed', 'unknown']);

function compare(before: unknown, after: unknown, pointer: string): Field['change'] {
  if (before === undefined || !pointer.startsWith('/') || /~(?![01])/u.test(pointer))
    return 'unknown';
  const left = candidateAt(before, pointer);
  const right = candidateAt(after, pointer);
  if (left === undefined) return right === undefined ? 'unknown' : 'added';
  if (right === undefined) return 'removed';
  return canonicalJson(left) === canonicalJson(right) ? 'unchanged' : 'changed';
}

/** Agent claims alone use declared dot paths. App paths are JSON Pointers. */
function pointerOf(check: AnswerCheck, claim: boolean): string | undefined {
  if (!check.path) return;
  if (!claim) return check.path;
  return (
    '/' +
    check.path
      .split('.')
      .map((part) => part.replace(/~/g, '~0').replace(/\//g, '~1'))
      .join('/')
  );
}

export function parserHistory(
  attempt: number,
  before: unknown,
  after: unknown,
  checks: readonly AnswerCheck[],
  config: ResolvedAnswerValidation,
  composedField?: string,
): History | undefined {
  const fields: Field[] = [];
  const compared = new Map<string, Field['change']>();
  const claims = config.agentChecks.includes('claims');
  const bindings = verificationBindings(config);
  for (const [checkIndex, row] of checks.entries()) {
    if (bindings?.some((b) => b.toolOnly && b.id === row.id && b.path === row.path)) continue;
    const pointer = pointerOf(row, claims && row.id.startsWith('agent:claims:'));
    if (!pointer) continue;
    const key = pointer.slice(1).split('/')[0].replace(/~1/g, '/').replace(/~0/g, '~');
    // A library composition after parsing supplies a different checked value.
    const change =
      key === composedField ? 'unknown' : compared.get(pointer) ?? compare(before, after, pointer);
    compared.set(pointer, change);
    fields.push(Object.freeze({ checkIndex, change }));
  }
  return fields.length ? Object.freeze({ attempt, fields: Object.freeze(fields) }) : undefined;
}

function data(value: unknown, key: string | number): unknown {
  if (!value || typeof value !== 'object') return;
  return Object.getOwnPropertyDescriptor(value, key)?.value;
}

/** Reopen a saved observation only with its original final successful attempt
 * and field pointers. Rebuild from the closed vocabulary. Copy no user data. */
export function savedParserHistory(state: Readonly<Record<string, unknown>>): History | undefined {
  try {
    const report = state.answerValidation;
    const history = data(report, 'parserHistory');
    if (!history || data(report, 'schemaAccepted') !== true) return;
    const attempts = state.outputAttempts;
    const attempt = data(history, 'attempt');
    if (!Array.isArray(attempts) || attempt !== attempts.length || attempt < 1) return;
    const last = data(attempts, attempt - 1);
    if (data(last, 'attempt') !== attempt || data(last, 'outcome') !== 'passed') return;
    const checks = data(report, 'checks');
    const rows = data(history, 'fields');
    if (
      !Array.isArray(checks) ||
      !Array.isArray(rows) ||
      !rows.length ||
      rows.length > checks.length
    )
      return;
    const fields: Field[] = [];
    let previous = -1;
    for (let i = 0; i < rows.length; i++) {
      const row = data(rows, i);
      const checkIndex = data(row, 'checkIndex');
      const change = data(row, 'change') as Field['change'];
      if (
        typeof checkIndex !== 'number' ||
        !Number.isSafeInteger(checkIndex) ||
        checkIndex <= previous ||
        checkIndex >= checks.length ||
        !changes.has(change)
      )
        return;
      const path = data(data(checks, checkIndex), 'path');
      if (typeof path !== 'string' || !path || isPlaceholder(path)) return;
      previous = checkIndex;
      fields.push({ checkIndex, change });
    }
    return { attempt, fields };
  } catch {
    return;
  }
}
