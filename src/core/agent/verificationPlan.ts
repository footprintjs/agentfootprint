import type { ResolvedAnswerValidation } from '../../answer-validation/types.js';
import { verificationPin } from '../../answer-validation/verification/pin.js';

/** One internal field for the native pause, conversation and crash carriers.
 * The host retains the plan. The digest checks compatibility, not authenticity. */
export function verificationPlanFields(config: ResolvedAnswerValidation | undefined) {
  const pin = verificationPin(config);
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
  if (storedVerificationPin(value) !== verificationPin(config))
    throw new TypeError('Resume requires the verification plan used by the original request.');
}
