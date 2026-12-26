import { ownData } from '../../../lib/boundedJson.js';
import type { VerificationSetup, Verifier } from '../types.js';
import { noteHostReader, enrollProjection } from './enrollment.js';
import { servedFields } from './served.js';
import { fieldSource, type Authority } from './source.js';

import { fieldRequirements, accepts, type Kind, type Field } from './search.js';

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
   * A boolean or count must say where it comes from. Use `from: 'reading'`
   * for direct values, or `from: 'search'` with trusted `asked` arguments
   * for a tool that declares its search, or an exact list of place names
   * for a tool that lists coverage. Only supply approved display names.
   * `nothingFound` defaults to false for booleans and zero for counts.
   * Change revision whenever the confirmed question changes.
   */
  readonly fields: readonly Field[];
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
  const { required, searches } = fieldRequirements(plan.fields);
  const { source, selector, witness } = fieldSource(plan, searches);
  if (searches && source.mode !== 'tool')
    throw new Error('Search verification requires a native tool.');
  if (
    (plan.projection !== undefined && plan.projection !== 'served') ||
    (plan.target !== undefined && plan.projection !== 'served')
  )
    throw new Error('Invalid verification projection.');
  const obligations = [...required].map(([key, kind]) => ({
    ...selector,
    kind,
    id: key,
    path: '/' + key,
  }));
  if (plan.projection === 'served') {
    return servedFields<T>(
      plan,
      source,
      required,
      (key, value) => {
        const kind = required.get(key);
        return kind !== undefined && accepts(kind, value);
      },
      undefined,
      searches,
    );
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
  if (searches && source.mode === 'tool')
    return enrollProjection(setup, {
      name: source.name,
      fields: [],
      allowed,
      searches,
      hostRead: true,
    });
  noteHostReader(setup, source.mode);
  return setup;
}
