import { copyJson, ownData } from '../../lib/boundedJson.js';
import { candidateAt } from '../paths.js';
import type {
  AnswerCheck,
  AnswerValidationContext,
  AnswerValidationOptions,
  ResolvedAnswerValidation,
} from '../types.js';
import { resolveAnswerValidation } from '../validate.js';
import { checkProjection, comparesToolEvidence, fieldSourceLabel } from './fields/enrollment.js';
import { compile } from './plan.js';
import { pinValidation, verificationPin } from './pin.js';
import { runSlot } from './run.js';
import type { VerificationSetup } from './types.js';

export type {
  Comparison,
  Decision,
  Obligation,
  Route,
  VerificationSetup,
  Verifier,
  Witness,
} from './types.js';

// A routed comparison cannot supply a missing comparison on behalf of
// a pre-existing validator, even when both refer to the same JSON path.
async function original(
  base: ResolvedAnswerValidation,
  answer: unknown,
  context: AnswerValidationContext,
) {
  const { checks } = ownData(await base.validate(answer, context), ['checks']);
  if (!Array.isArray(checks) || checks.length > base.limits.maxChecks)
    throw new Error('Invalid base checks.');
  const rows = copyJson(checks, base.limits.maxChecks * 4096, true) as readonly AnswerCheck[];
  const compared = rows.filter(
    (r) => r.disposition === 'checked-pass' || r.disposition === 'checked-fail',
  );
  if (
    !compared.length ||
    base.requiredPaths?.some(
      (path) => candidateAt(answer, path) === undefined || !compared.some((r) => r.path === path),
    )
  ) {
    return [
      ...rows,
      {
        id: 'verification:base-incomplete',
        disposition: 'unreachable' as const,
        reason: 'base-incomplete',
      },
    ];
  }
  return rows;
}

/** The field a check covers whole: a path of exactly one segment. A check on
 * `/a/b` says nothing about the rest of `/a`, so it covers no field. */
function wholeField(path: string | undefined): string | undefined {
  if (path === undefined || !/^\/[^/]+$/u.test(path)) return undefined;
  return path.slice(1).replace(/~1/g, '/').replace(/~0/g, '~');
}

/** A closed plan owes a verdict on every top-level field the answer carries.
 * An answer that is not a plain object has no fields to account for, so it
 * cannot be closed either. The row names no field: the key is the model's text. */
function undeclared(
  answer: unknown,
  declared: ReadonlySet<string>,
  rows: readonly AnswerCheck[],
): AnswerCheck[] {
  const covered = new Set(declared);
  for (const { disposition, path } of rows) {
    const field = wholeField(path);
    if (field !== undefined && (disposition === 'checked-pass' || disposition === 'checked-fail'))
      covered.add(field);
  }
  const plain = answer !== null && typeof answer === 'object' && !Array.isArray(answer);
  if (plain && Object.keys(answer).every((key) => covered.has(key))) return [];
  return [
    {
      id: 'verification:undeclared-field',
      disposition: 'unreachable' as const,
      reason: 'undeclared-field',
    },
  ];
}

/** Internal enrollment only. One host policy, one native assessment and one saved report. */
export function routeVerification<T = unknown>(
  options: VerificationSetup<T>,
): AnswerValidationOptions<T> {
  const setup = ownData(options, [
    'task',
    'revision',
    'obligations',
    'routes',
    'verifiers',
    'allowed',
    'read',
    'admit',
    'base',
    'closed',
  ]) as unknown as VerificationSetup<T>;
  checkProjection(setup);
  const base = setup.base === undefined ? undefined : resolveAnswerValidation(setup.base);
  if (verificationPin(base)) throw new Error('Verification already configured.');
  const { allowed, read, admit, revision } = setup;
  if ([allowed, read, admit].some((fn) => typeof fn !== 'function'))
    throw new Error('Missing verification authority.');
  const { slots, requiredPaths, pin } = compile(setup, base);
  // Library field verifiers only compare scalars. A successful match says
  // nothing about the time range represented by that measurement.
  if (
    base?.requestedFacts &&
    fieldSourceLabel(read).toolFieldSource &&
    slots.some(({ id }) => base.requestedFacts?.items.some((item) => item.time?.checkId === id))
  )
    throw new Error('requestedFacts requires a separate period comparison.');
  // A tool's argument or its returned identity says nothing on its own
  // about what the candidate states at the same path.
  if (
    base?.requestedFacts &&
    slots.some(
      ({ id, obligation }) =>
        comparesToolEvidence(read, obligation.id) &&
        base.requestedFacts?.items.some((item) => item.checkId === id || item.time?.checkId === id),
    )
  )
    throw new Error('requestedFacts requires a comparison of the answer.');
  const host = Object.freeze({ allowed, read, admit, revision });
  const declared =
    setup.closed === true
      ? new Set(slots.flatMap(({ obligation }) => wholeField(obligation.path) ?? []))
      : undefined;
  return pinValidation<T>(
    {
      id: base?.id ?? 'stand-verification',
      version: base?.version ?? pin,
      mode: base?.mode ?? 'observe',
      requiredPaths,
      ...(base && {
        limits: { ...base.limits, maxChecks: base.limits.maxChecks + slots.length + 2 },
      }),
      ...(base?.requestedFacts && { requestedFacts: base.requestedFacts }),
      ...(base?.agentChecks.length && { agentChecks: base.agentChecks }),
      async validate(answer, context) {
        const previous = base ? await original(base, answer, context) : [];
        const pending = await Promise.all(slots.map((s) => runSlot(s, host, answer, context)));
        return {
          checks: [
            ...previous,
            ...pending.map((finish) => finish()),
            ...(declared ? undeclared(answer, declared, previous) : []),
          ],
        };
      },
    },
    pin,
    Object.freeze(
      slots.map(({ id, obligation }) =>
        Object.freeze({
          id,
          path: obligation.path,
          ...(comparesToolEvidence(read, obligation.id) && { toolOnly: true as const }),
        }),
      ),
    ),
    read,
  );
}
