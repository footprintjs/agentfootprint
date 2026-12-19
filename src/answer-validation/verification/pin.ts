import type { AnswerValidationOptions, ResolvedAnswerValidation } from '../types.js';
import { carryProjection } from './fields/enrollment.js';

// Identity is carried by the callback through the existing validator resolution.
// No public configuration key or executable checkpoint payload is needed.
const policies = [
  'id',
  'version',
  'mode',
  'limits',
  'agentChecks',
  'requiredPaths',
  'requestedFacts',
] as const;
type Policy = Pick<AnswerValidationOptions, (typeof policies)[number]>;
export interface VerificationBinding {
  readonly id: string;
  readonly path: string;
  /** This obligation checks the tool's own argument or return. */
  readonly toolOnly?: true;
}
const pins = new WeakMap<
  object,
  { pin: string; policy: Policy; bindings: readonly VerificationBinding[] }
>();

export function verificationBindings(config: ResolvedAnswerValidation) {
  return pins.get(config.validate)?.bindings;
}

export function pinValidation<T>(
  config: AnswerValidationOptions<T>,
  pin: string,
  bindings: readonly VerificationBinding[],
  reader?: object,
): AnswerValidationOptions<T> {
  if (!/^[0-9a-f]{64}$/u.test(pin)) throw new Error('Invalid verification plan identity.');
  const validate = config.validate;
  const pinned: AnswerValidationOptions<T> = {
    ...config,
    validate: (answer, context) => validate(answer, context),
  };
  if (pinned.limits) Object.freeze(pinned.limits);
  if (pinned.agentChecks) Object.freeze(pinned.agentChecks);
  if (pinned.requiredPaths) Object.freeze(pinned.requiredPaths);
  if (reader) carryProjection(reader, pinned.validate);
  pins.set(pinned.validate, { pin, policy: pinned, bindings });
  return Object.freeze(pinned);
}

export function verificationPin(config: ResolvedAnswerValidation | undefined): string | undefined {
  return config && pins.get(config.validate)?.pin;
}

export function carryVerificationPin(
  source: Record<string, unknown>,
  resolved: ResolvedAnswerValidation,
): ResolvedAnswerValidation {
  const entry = pins.get(source.validate as object);
  if (entry) {
    if (policies.some((key) => source[key] !== entry.policy[key]))
      throw new Error('A pinned verification policy cannot be changed.');
    carryProjection(source.validate as object, resolved.validate);
    pins.set(resolved.validate, { ...entry, policy: resolved });
  }
  return resolved;
}
