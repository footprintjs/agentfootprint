import { copyJson } from '../../../lib/boundedJson.js';
import { readCallOccurrenceKey } from '../../../lib/callOccurrence.js';
import { sha256Hex } from '../../../lib/sha256.js';
import { toolBytesOf } from '../../../lib/toolBytes.js';
import { utf8Length } from '../../../lib/utf8.js';
import type { LLMMessage } from '../../../provider-contract/types.js';
import { isPlaceholder } from '../../../redaction/marker.js';
import {
  COVERAGE_MARKER,
  readCoverageLedger,
  readDeclaredLedger,
} from '../../../semantics/coverage/recognize.js';
import type { SearchField } from './search.js';
import { selectFact, type FactSelection } from '../observation/fact.js';

export interface ServedFieldPlan {
  readonly fact?: FactSelection;
  readonly searches?: readonly SearchField[];
  readonly hostRead?: true;
  readonly name: string;
  readonly fields: readonly string[];
  readonly target?: { readonly argument: string; readonly field: string };
  allowed(occurrence?: string): boolean;
}

export interface Entry {
  readonly id: string;
  readonly nativeKey: string;
  readonly argument?: Scalar;
  returned?: Scalar;
  beforeHooks?: Readonly<Record<string, Scalar>>;
  body?: string;
  factBody?: string;
  rewritten?: boolean;
}

type Scalar = string | number | boolean;
const maxBytes = 128 * 1024;

/** Read just one ordinary property, never an accessor or an inherited default. */
export function scalar(object: unknown, key: string): Scalar | undefined {
  try {
    if (!object || typeof object !== 'object' || Array.isArray(object)) return;
    const field = Object.getOwnPropertyDescriptor(object, key);
    if (!field?.enumerable || !('value' in field)) return;
    const value: unknown = field.value;
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (
      typeof value === 'string' &&
      value.length <= maxBytes &&
      !isPlaceholder(value) &&
      utf8Length(value) <= maxBytes
    )
      return value;
  } catch {
    // A host object that cannot be read is never a reason to interrupt execution.
  }
  return;
}

export function bodyDigest(content: string) {
  if (typeof content !== 'string' || content.length > maxBytes || utf8Length(content) > maxBytes)
    return;
  return sha256Hex(JSON.stringify(content));
}

/** Only accept a complete object in the library's compact JSON encoding.
 * A duplicate member, a rounded number or a trailing second value cannot round-trip. */
export function structured(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    if (value.length > maxBytes || utf8Length(value) > maxBytes) return;
    const data = copyJson(JSON.parse(value), maxBytes, true);
    return JSON.stringify(data) === value ? data : undefined;
  } catch {
    return;
  }
}

/** Unwrap only a recognized coverage result. A domain object called result
 * on its own is ordinary data, and a journaled null never falls back. */
export function fieldBody(parsed: unknown, original = false) {
  try {
    // A raw tool object might contain getters. Only consult the recognizer
    // on detached JSON. The literal 'declared' exists before composition.
    if (!parsed || typeof parsed !== 'object' || !Object.hasOwn(parsed, COVERAGE_MARKER))
      return parsed;
    const data = copyJson(parsed, maxBytes, true);
    const ledger = readCoverageLedger(data) ?? (original ? readDeclaredLedger(data) : undefined);
    return ledger ? ledger.result : parsed;
  } catch {
    return;
  }
}

/** Detached scalars only. The result itself can be edited in place by a later hook. */
export function selectFields(plan: ServedFieldPlan, value: unknown) {
  const parsed = structured(value);
  const data = plan.fact ? selectFact(plan.fact, parsed) : fieldBody(parsed);
  const fields: Record<string, Scalar> = Object.create(null) as Record<string, Scalar>;
  for (const key of plan.fields) {
    const field = scalar(data, key);
    if (field !== undefined) fields[key] = field;
  }
  return Object.freeze(fields);
}

/** Pin one committed tool result to the accepted request at the same position.
 * The provider copy deliberately lacks the recording-only occurrence address. */
export function project(
  plan: ServedFieldPlan,
  entry: Entry,
  committed: readonly LLMMessage[],
  wire: readonly LLMMessage[],
  positions?: readonly (number | undefined)[],
) {
  if (
    !entry.body ||
    (plan.fact && (!entry.beforeHooks || entry.factBody !== entry.body)) ||
    committed.length > 512 ||
    wire.length > 512 ||
    (positions ? positions.length !== wire.length : committed.length !== wire.length)
  )
    return;
  const belongs = (row: LLMMessage) => row.role === 'tool' && row.toolCallId === entry.id;
  const matches = committed.filter(belongs);
  if (matches.length !== 1 || wire.filter(belongs).length !== 1) return;
  const original = matches[0];
  const index = committed.indexOf(original);
  const sent = wire[positions ? positions.indexOf(index) : index];
  if (
    !sent ||
    !belongs(sent) ||
    sent.toolName !== plan.name ||
    original.toolName !== plan.name ||
    readCallOccurrenceKey(original) !== entry.nativeKey ||
    original.notDispatched ||
    original.outcome ||
    original.toolResultOrigin ||
    original.toolResultDisposition === 'withheld' ||
    (original.toolResultExecution !== undefined && original.toolResultExecution !== 'returned') ||
    original.content !== sent.content
  )
    return;
  const body = toolBytesOf(original);
  if (bodyDigest(body) !== entry.body) return;
  const fields = selectFields(plan, body);
  const before = entry.beforeHooks;
  const rewritten =
    entry.rewritten === true ||
    original.toolResultDisposition === 'rewritten' ||
    (before !== undefined &&
      plan.fields.some(
        (key) =>
          before[key] !== undefined && fields[key] !== undefined && before[key] !== fields[key],
      ));
  return Object.freeze({
    fields,
    rewritten,
    argument: entry.argument,
    returned: entry.returned,
  });
}
