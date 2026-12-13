import { isJsonFaithful } from '../../../lib/jsonFaithful.js';
import { runKeepsOut } from '../../../redaction/runRedaction.js';
import type { ToolResultStatus } from '../../../semantics/toolOutcome.js';
import { refusalIssues } from '../../../semantics/overclaim.js';
import {
  readCallOccurrenceKey,
  storedCallOccurrenceField,
  type CallOccurrenceKey,
} from '../../../lib/callOccurrence.js';
import type { NegativeRuntimeCall } from './capture.js';

/** Statuses for which a declaration cannot establish a successful lookup. */
export function reportsNoRead(status: ToolResultStatus | undefined): boolean {
  return (
    status === 'invalid' || status === 'denied' || status === 'failure' || status === 'pending'
  );
}

/** A protected key anywhere in the original return rules out precise evidence. */
function hasPrivateResultKey(scope: object, value: unknown): boolean {
  return (
    value !== null &&
    typeof value === 'object' &&
    Object.entries(value).some(
      ([key, item]) => runKeepsOut(scope, key) || hasPrivateResultKey(scope, item),
    )
  );
}

/** Judge direct and page declarations on the same detached, recordable data. */
export function negativeReturnSnapshot<T>(scope: object, value: T) {
  if (!isJsonFaithful(value)) return { copy: value, keptOut: true };
  try {
    const copy = structuredClone(value);
    return { copy, keptOut: hasPrivateResultKey(scope, copy) };
  } catch {
    return { copy: value, keptOut: true };
  }
}

/** Occurrence evidence kept with the application's validation report. */
export interface NegativeDeclarationOccurrence {
  readonly toolCallId: string;
  readonly iteration: number;
  readonly callOccurrenceKey?: CallOccurrenceKey;
}

export interface NegativeOverclaim extends Partial<NegativeDeclarationOccurrence> {
  readonly tool: string;
  readonly code: 'refusal-asserts-absence';
  readonly turn: number;
}

export function hasOverclaim(
  rows: readonly NegativeOverclaim[],
  tool: string,
  turn: number,
  occurrence?: NegativeDeclarationOccurrence,
): boolean {
  const key = occurrence === undefined ? undefined : readCallOccurrenceKey(occurrence);
  return rows.some((row) => {
    if (row.turn !== turn || row.tool !== tool) return false;
    if (occurrence === undefined) return true;
    const rowKey = readCallOccurrenceKey(row);
    if (key !== undefined || rowKey !== undefined) return typeof key === 'string' && rowKey === key;
    return row.toolCallId === occurrence.toolCallId && row.iteration === occurrence.iteration;
  });
}

/** Use only the call whose native return supplied the declaration. */
export function returnedDeclarationOf(
  calls: readonly NegativeRuntimeCall[],
  resultId: string | undefined,
  tool: string,
  turn: number,
): NegativeDeclarationOccurrence | undefined {
  if (resultId === undefined) return undefined;
  const call = calls.find((candidate) => candidate.resultId === resultId);
  if (
    call?.dispatched !== true ||
    call.keptOut === true ||
    call.toolName !== tool ||
    call.turn !== turn ||
    typeof call.toolCallId !== 'string' ||
    call.toolCallId === ''
  )
    return undefined;
  return {
    toolCallId: call.toolCallId,
    iteration: call.batch,
    ...storedCallOccurrenceField(call),
  };
}

export function refusalOverclaims(
  value: unknown,
  args?: Readonly<Record<string, unknown>>,
): boolean {
  const direct = refusalIssues(value, 'result');
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  const contextual = Object.entries(args ?? {}).some(
    ([argument, sent]) =>
      refusalIssues({ text, argument, ...(typeof sent === 'string' && { value: sent }) }, 'result')
        .length > 0,
  );
  return direct.length > 0 || contextual;
}

export const DECLARATION_CHECK_PREFIX = 'agent:negative-claims:declaration:';

export function overclaimCheckOf(tool: string, index: number) {
  return {
    id: `${DECLARATION_CHECK_PREFIX}${index}`,
    path: '/',
    index,
    kind: 'unknown' as const,
    code: 'declaration-overclaimed',
    disposition: 'not-applicable' as const,
    tools: [tool],
    results: [],
  };
}
