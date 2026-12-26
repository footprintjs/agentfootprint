import { copyJson, ownData } from '../../../lib/boundedJson.js';
import { sha256Hex } from '../../../lib/sha256.js';
import { stableJson } from '../../../lib/stableJson.js';
import { isPlaceholder } from '../../../redaction/marker.js';
import { enrollObservations } from '../fields/enrollment.js';
import type { Comparison, Decision, Obligation, Route, VerificationSetup } from '../types.js';
import { compareObservation, timeReasons, timestamp, valueReasons } from './compare.js';
import { observationSource } from './source.js';
import type { ObservationField, ObservationVerificationOptions } from './types.js';

function requirePolicy(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid or ambiguous observation policy.');
}
function identifier(v: unknown) {
  return typeof v === 'string' && v.length <= 256 && !!v.trim() && !isPlaceholder(v);
}
function validate(field: ObservationField) {
  ownData(field, [
    'key',
    'tool',
    'subject',
    'unit',
    'scope',
    'snapshot',
    'freshness',
    'compare',
    'historicalOccurrence',
  ]);
  const { key, tool, subject, unit, scope, snapshot, freshness, compare, historicalOccurrence } =
    field;
  requirePolicy(
    typeof key === 'string' &&
      /^[A-Za-z][A-Za-z0-9_-]{0,43}$/u.test(key) &&
      !isPlaceholder(key) &&
      key !== 'agent' &&
      key !== 'verification' &&
      [tool, subject, unit, scope].every(identifier),
  );
  if (snapshot !== undefined) requirePolicy(identifier(snapshot));
  if (historicalOccurrence !== undefined)
    requirePolicy(identifier(historicalOccurrence) && compare === undefined);
  if (freshness !== undefined) {
    ownData(freshness, ['asOfMs', 'maxAgeMs']);
    requirePolicy(
      timestamp(freshness.asOfMs) &&
        Number.isSafeInteger(freshness.maxAgeMs) &&
        freshness.maxAgeMs >= 0,
    );
  }
  if (compare !== undefined) {
    ownData(compare, ['tool', 'policy']);
    requirePolicy(
      identifier(compare.tool) &&
        compare.tool !== tool &&
        (compare.policy === 'agreement' || compare.policy === 'primary'),
    );
  }
}

/**
 * Build a closed, opt-in verification plan for scalar observations authenticated
 * by the host. Each value uses key:observation@1. A freshness limit adds
 * age.key:freshness@1 at the same answer path for requestedFacts.time.
 * Include a real enforcing base validator to withhold a nonpassing answer.
 * Make a fresh plan and revision for each run, grant or change of meaning.
 * A declared comparison needs one successful, authorized call to each tool.
 */
export function observationVerification<T = unknown>(
  options: ObservationVerificationOptions,
): VerificationSetup<T> {
  const plan = ownData(options, [
    'task',
    'revision',
    'fields',
    'allowed',
    'read',
  ]) as unknown as ObservationVerificationOptions;
  const { task, revision } = plan;
  requirePolicy(
    identifier(revision) && typeof plan.allowed === 'function' && typeof plan.read === 'function',
  );
  const fields = copyJson(plan.fields, 32768, true, 5) as readonly ObservationField[];
  requirePolicy(Array.isArray(fields) && fields.length && fields.length <= 32);
  const slots = new Map<string, ObservationField>();
  const obligations: Obligation[] = [];
  const routes: Route[] = [];
  for (const field of fields) {
    validate(field);
    const encoded = stableJson(field);
    requirePolicy(encoded);
    const digest = sha256Hex(encoded);
    const scope = 'reading.' + digest.slice(0, 32);
    const contract = 'policy.' + digest.slice(32);
    for (const kind of field.freshness ? ['observation', 'freshness'] : ['observation']) {
      const id = (kind === 'freshness' ? 'age.' : '') + field.key;
      requirePolicy(!slots.has(id) && slots.size < 32);
      slots.set(id, field);
      obligations.push({ id, kind, scope, contract, path: '/' + field.key });
      routes.push({ task, kind, scope, contract, verifier: kind + '@1', timeoutMs: 1500 });
    }
  }
  function compare({ obligation, value, evidence }: Comparison): Decision {
    const field = slots.get(obligation.id);
    requirePolicy(field && obligation.path === '/' + field.key && evidence.revision === revision);
    return compareObservation(field, obligation.kind === 'freshness', value, evidence.data);
  }
  const setup: VerificationSetup<T> = {
    task,
    revision,
    obligations,
    routes,
    closed: true,
    verifiers: [
      { key: 'observation@1', shows: 'support', reasons: valueReasons, compare },
      { key: 'freshness@1', shows: 'support', reasons: timeReasons, compare },
    ],
    ...observationSource(plan, slots),
    admit(input, proposed) {
      const decision = compare(input);
      return decision.disposition === proposed.disposition && decision.reason === proposed.reason;
    },
  };
  return enrollObservations(setup, fields);
}
