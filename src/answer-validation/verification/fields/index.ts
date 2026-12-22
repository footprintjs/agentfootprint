import { copyJson, ownData } from '../../../lib/boundedJson.js';
import type { VerificationSetup, Verifier } from '../types.js';
import { noteHostReader } from './enrollment.js';
import { servedFields } from './served.js';
import { fieldSource, type Authority } from './source.js';

/** @inline */
type Kind = 'boolean' | 'text' | 'count' | 'measurement';

/** Trusted field requirements for one structured response, fixed before the model answers.
 * Bind the reader to the current authorized run, tool occurrence and data revision.
 * By default the host supplies and vouches for all field values. With the
 * served projection, the reader supplies occurrence and revision only. Use
 * an empty values object. Field comparisons use the accepted tool message.
 * The synchronous grant check runs before reading and through final admission.
 */
export interface ToolFieldVerificationOptions extends Authority {
  /** Opt into the actual compact JSON object submitted to the answering provider.
   * Only a fresh native tool call qualifies. No fallback to host-supplied values. */
  readonly projection?: 'served';
  /** With projection 'served', independently check a trusted request value
   * against an effective argument, the returned field and the proposed field.
   * Resolve the value before the run and change revision when it changes.
   * Uses three additional checks. This validates the answer after execution. */
  readonly target?: {
    readonly field: string;
    readonly argument: string;
    readonly value: string | number;
  };
  /** Stable, non-sensitive task ID used to pin the plan. */
  readonly task: string;
  /** One to 32 distinct non-sensitive top-level keys in replay order.
   * Name each requirement with a key and its kind, 'boolean', 'text', 'count' or 'measurement'.
   */
  readonly fields: readonly { readonly key: string; readonly kind: Kind }[];
}

function accepts(kind: Kind, value: unknown) {
  switch (kind) {
    case 'count':
      return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
    case 'measurement':
      return typeof value === 'number' && Number.isFinite(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'text':
      return typeof value === 'string' && value.trim().length > 0;
  }
}

function check(kind: Kind): Verifier {
  return {
    key: 'tool-' + kind + '@1',
    reasons: ['matches-read', 'differs-from-read', 'invalid-reading'],
    compare({ value, evidence }) {
      if (!accepts(kind, evidence.data))
        return { disposition: 'unreachable', reason: 'invalid-reading' };
      return value === evidence.data
        ? { disposition: 'checked-pass', reason: 'matches-read' }
        : { disposition: 'checked-fail', reason: 'differs-from-read' };
    },
  };
}

/** Construct a native answer verification plan for one scoped tool call.
 * Each field routes to an exact text, nonnegative safe count or finite number check.
 * Supply one successful tool call by name, or an authorized parent occurrence for a
 * tool-free agent. In `parent` mode the run records no call, so the occurrence and
 * the reading rest on the host alone. Each validation reads one bounded snapshot.
 * Missing claims, incomplete histories and unavailable evidence cannot pass.
 * This observes by default. Inspect the report before displaying the result or pass
 * `{ ...plan, base: yourValidationPolicy }` to `.answerVerification()` for enforcement.
 * Project your schema to the declared fields. A top-level field that no requirement
 * names and no base check compared leaves the report unverified (`undeclared-field`).
 */
export function toolFieldVerification<T = unknown>(
  options: ToolFieldVerificationOptions,
): VerificationSetup<T> {
  const plan = ownData(options, [
    'task',
    'revision',
    'fields',
    'source',
    'allowed',
    'read',
    'projection',
    'target',
  ]) as unknown as ToolFieldVerificationOptions;
  const { task, revision, allowed } = plan;
  const { source, selector, witness } = fieldSource(plan);
  if (
    (plan.projection !== undefined && plan.projection !== 'served') ||
    (plan.target !== undefined && plan.projection !== 'served')
  )
    throw new Error('Invalid verification projection.');
  const fields = copyJson(plan.fields, 16384, true) as ToolFieldVerificationOptions['fields'];
  if (!Array.isArray(fields) || !fields.length || fields.length > 32)
    throw new Error('Invalid tool field list.');
  const required = new Map<string, Kind>();
  const obligations = fields.map((field) => {
    const { key, kind } = ownData(field, ['key', 'kind']);
    if (
      typeof key !== 'string' ||
      !/^[A-Za-z][A-Za-z0-9_.-]{0,47}$/u.test(key) ||
      required.has(key) ||
      key === 'agent' ||
      key === 'verification' ||
      (kind !== 'boolean' && kind !== 'text' && kind !== 'count' && kind !== 'measurement')
    )
      throw new Error('Invalid or repeated tool field.');
    required.set(key, kind);
    return { ...selector, kind, id: key, path: '/' + key };
  });
  if (plan.projection === 'served') {
    return servedFields<T>(plan, source, required, (key, value) => {
      const kind = required.get(key);
      return kind !== undefined && accepts(kind, value);
    });
  }
  const kinds = [...new Set(required.values())];
  const verifiers = kinds.map(check);
  const setup: VerificationSetup<T> = {
    task,
    revision,
    obligations,
    verifiers,
    routes: kinds.map((kind, i) => ({
      ...selector,
      task,
      kind,
      verifier: verifiers[i].key,
      timeoutMs: 1500,
    })),
    allowed: (_, occurrence) => allowed(occurrence),
    closed: true,
    read: witness,
    admit({ obligation, value, evidence }, proposed) {
      const kind = required.get(obligation.id);
      if (
        !kind ||
        obligation.kind !== kind ||
        obligation.path !== '/' + obligation.id ||
        evidence.revision !== revision ||
        !accepts(kind, evidence.data)
      )
        return false;
      return value === evidence.data
        ? proposed.disposition === 'checked-pass' && proposed.reason === 'matches-read'
        : proposed.disposition === 'checked-fail' && proposed.reason === 'differs-from-read';
    },
  };
  noteHostReader(setup, source.mode);
  return setup;
}
