import type { ResolvedAnswerValidation } from '../../answer-validation/types.js';
import type { DeclaredClaim } from '../../integrity/unsupported-claim/check.js';
import { requestedFactsPin } from '../../answer-validation/requestedFacts/plan.js';
import { verificationPin } from '../../answer-validation/verification/pin.js';

// Bind a fresh resolved object, never a callback shared by multiple agents.
const requests = new WeakMap<ResolvedAnswerValidation, string>();
export function bindRequestedFacts(
  config: ResolvedAnswerValidation,
  claims: readonly DeclaredClaim[] | undefined,
  enabled: boolean,
) {
  if (!config.requestedFacts) return config;
  if (!enabled) throw new Error('requestedFacts requires the answer layer.');
  const bound = Object.freeze({ ...config });
  requests.set(bound, requestedFactsPin(config, claims ?? [], verificationPin(config)));
  return bound;
}
function planPin(config: ResolvedAnswerValidation | undefined) {
  return config && (requests.get(config) ?? verificationPin(config));
}

/** One internal field for the native pause, conversation and crash carriers.
 * The host retains the plan. The digest checks compatibility, not authenticity. */
export function verificationPlanFields(config: ResolvedAnswerValidation | undefined) {
  const pin = planPin(config);
  return pin === undefined ? undefined : { verificationPlanPin: pin };
}

/** Validate the field before any checkpoint copying can invoke an accessor. */
export function storedVerificationPin(value: object): string | undefined {
  if (!('verificationPlanPin' in value)) return undefined;
  const slot = Object.getOwnPropertyDescriptor(value, 'verificationPlanPin');
  if (!slot?.enumerable || typeof slot.value !== 'string' || !/^[0-9a-f]{64}$/u.test(slot.value))
    throw new TypeError('Invalid verification plan identity in checkpoint.');
  return slot.value;
}

/** Only a new user turn may add, change or remove the verification plan. */
export function requireVerificationPlan(
  value: object,
  config: ResolvedAnswerValidation | undefined,
): void {
  if (storedVerificationPin(value) !== planPin(config))
    throw new TypeError('Resume requires the verification plan used by the original request.');
}
