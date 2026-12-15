import { copyJson, ownData } from '../../lib/boundedJson.js';
import { candidateAt } from '../paths.js';
import type {
  AnswerCheck,
  AnswerValidationContext,
  AnswerValidationOptions,
  ResolvedAnswerValidation,
} from '../types.js';
import { resolveAnswerValidation } from '../validate.js';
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
  ]) as unknown as VerificationSetup<T>;
  const base = setup.base === undefined ? undefined : resolveAnswerValidation(setup.base);
  if (verificationPin(base)) throw new Error('Verification already configured.');
  const { allowed, read, admit, revision } = setup;
  if ([allowed, read, admit].some((fn) => typeof fn !== 'function'))
    throw new Error('Missing verification authority.');
  const { slots, requiredPaths, pin } = compile(setup, base);
  const host = Object.freeze({ allowed, read, admit, revision });
  return pinValidation<T>(
    {
      id: base?.id ?? 'stand-verification',
      version: base?.version ?? pin,
      mode: base?.mode ?? 'observe',
      requiredPaths,
      ...(base && {
        limits: { ...base.limits, maxChecks: base.limits.maxChecks + slots.length + 1 },
      }),
      ...(base?.agentChecks.length && { agentChecks: base.agentChecks }),
      async validate(answer, context) {
        const previous = base ? await original(base, answer, context) : [];
        const pending = await Promise.all(slots.map((s) => runSlot(s, host, answer, context)));
        return { checks: [...previous, ...pending.map((finish) => finish())] };
      },
    },
    pin,
    Object.freeze(slots.map(({ id, obligation }) => Object.freeze({ id, path: obligation.path }))),
  );
}
