import { ownData } from '../../../lib/boundedJson.js';
import { sha256Hex } from '../../../lib/sha256.js';
import type { Comparison, Decision, VerificationSetup, Verifier } from '../types.js';
import type { FactSelection } from '../observation/fact.js';
import { enrollProjection } from './enrollment.js';
import { servedSnapshot } from './live.js';
import type { SearchField } from './search.js';
import { scalar } from './projection.js';
import { occurrenceOf, type Authority, type Source } from './source.js';

type Target = {
  readonly field: string;
  readonly argument: string;
  readonly value: string | number;
};
const targetChecks = ['target-argument', 'target-returned', 'target-answer'] as const;

function readTarget(input: unknown, accepts: (key: string, value: unknown) => boolean) {
  if (input === undefined) return;
  const target = ownData(input, ['field', 'argument', 'value']);
  const { field, argument } = target;
  const value = scalar(target, 'value');
  if (
    typeof field !== 'string' ||
    typeof argument !== 'string' ||
    !/^[A-Za-z][A-Za-z0-9_.-]{0,47}$/u.test(argument) ||
    value === undefined ||
    typeof value === 'boolean' ||
    !accepts(field, value)
  )
    throw new Error('Invalid verification target.');
  return Object.freeze({ field, argument, value });
}

function match(actual: unknown, expected: unknown, source: string): Decision {
  return actual === expected
    ? { disposition: 'checked-pass', reason: 'matches-' + source }
    : { disposition: 'checked-fail', reason: 'differs-from-' + source };
}

/** Host attestation supplies the active grant, occurrence and revision. None
 * of its proposed field values can replace the observed result. */
export function servedFields<T>(
  plan: Authority & { task: string; target?: Target },
  source: Source,
  required: ReadonlyMap<string, string>,
  accepts: (field: string, value: unknown) => boolean,
  fact?: FactSelection,
  searches?: readonly SearchField[],
): VerificationSetup<T> {
  if (source.mode !== 'tool') throw new Error('Served verification requires a native tool.');
  const { task, revision, allowed, read } = plan;
  const target = readTarget(plan.target, accepts);
  const checks = new Map(required);
  if (target) {
    if (required.size + targetChecks.length > 32)
      throw new Error('Too many verification requirements for a target.');
    for (const id of targetChecks) {
      if (required.has(id)) throw new Error('Reserved target check name.');
      checks.set(id, id);
    }
  }
  // Bind the source and mapping. The target value stays private. The host
  // must change revision whenever the authorized task or target changes.
  const digest = sha256Hex(
    JSON.stringify([
      'served',
      source.name,
      target?.field,
      target?.argument,
      ...(fact ? [fact] : []),
      ...(searches ? [searches] : []),
    ]),
  );
  const selector = {
    scope: 'source.' + digest.slice(0, 32),
    contract: 'served.' + digest.slice(32),
  };
  const pathOf = (id: string) => '/' + (target && !required.has(id) ? target.field : id);
  const obligations = [...checks].map(([id, kind]) => ({
    ...selector,
    id,
    kind,
    path: pathOf(id),
  }));
  const authorize = async (occurrence: string, signal: AbortSignal) => {
    const raw = await read(occurrence, signal);
    if (!raw || signal.aborted || allowed(occurrence) !== true) return false;
    const receipt = ownData(raw, ['occurrence', 'revision', 'values']);
    return receipt.occurrence === occurrence && receipt.revision === revision;
  };
  const approvals = new WeakMap<object, Promise<boolean>>();
  const witness: VerificationSetup['read'] = async ({ id }, { toolCalls, signal }) => {
    const occurrence = occurrenceOf(source, toolCalls);
    if (
      !occurrence ||
      signal.aborted ||
      allowed(occurrence) !== true ||
      !servedSnapshot(toolCalls, witness, occurrence)
    )
      return;
    let approval = approvals.get(toolCalls);
    if (!approval) {
      approval = authorize(occurrence, signal);
      approvals.set(toolCalls, approval);
    }
    if (!(await approval) || signal.aborted || allowed(occurrence) !== true) return;
    const snapshot = servedSnapshot(toolCalls, witness, occurrence);
    if (!snapshot) return;
    if (required.has(id)) {
      const actual = snapshot.fields[id];
      if (actual !== undefined)
        return { occurrence, revision, data: { actual, rewritten: snapshot.rewritten } };
    } else if (target && checks.has(id)) {
      const actual =
        id === 'target-argument'
          ? snapshot.argument
          : id === 'target-returned'
          ? snapshot.returned
          : target.value;
      if (actual !== undefined && accepts(target.field, actual))
        return { occurrence, revision, data: actual === target.value };
    }
    return;
  };
  function judge({ obligation, value, evidence }: Comparison): Decision {
    const { id } = obligation;
    if (target && !required.has(id)) {
      if (id === 'target-answer') return match(value, target.value, 'target');
      return match(evidence.data, true, 'target');
    }
    const { actual, rewritten } = ownData(evidence.data, ['actual', 'rewritten']);
    if (!accepts(id, actual)) return { disposition: 'unreachable', reason: 'invalid-served-field' };
    return match(value, actual, rewritten === true ? 'rewrite' : 'served');
  }
  const kinds = [...new Set(checks.values())];
  const verifiers = kinds.map(
    (kind): Verifier => ({
      key: 'served-' + kind + '@1',
      reasons: kind.startsWith('target-')
        ? ['matches-target', 'differs-from-target']
        : [
            'matches-served',
            'differs-from-served',
            'matches-rewrite',
            'differs-from-rewrite',
            'invalid-served-field',
          ],
      compare: judge,
    }),
  );
  const setup: VerificationSetup<T> = {
    task,
    revision,
    obligations,
    verifiers,
    closed: true,
    routes: kinds.map((kind, index) => ({
      ...selector,
      kind,
      task,
      verifier: verifiers[index].key,
      timeoutMs: 1500,
    })),
    read: witness,
    allowed: (_, occurrence) => allowed(occurrence),
    admit(input, proposed) {
      const { id, kind, path } = input.obligation;
      if (input.evidence.revision !== revision || checks.get(id) !== kind || pathOf(id) !== path)
        return false;
      const admitted = judge(input);
      return admitted.reason === proposed.reason && admitted.disposition === proposed.disposition;
    },
  };
  return enrollProjection(setup, {
    name: source.name,
    fields: [...required.keys()],
    ...(fact && { fact }),
    ...(searches && { searches }),
    allowed,
    ...(target && { target: { field: target.field, argument: target.argument } }),
  });
}
