import type { AnswerValidationContext, AnswerValidationOptions } from '../types.js';

/** All selectors are host data frozen before generation. No wildcard or priority matching. */
export interface Selector {
  readonly kind: string;
  readonly scope: string;
  readonly contract: string;
}
export interface Obligation extends Selector {
  readonly id: string;
  readonly path: string;
}
export interface Route extends Selector {
  readonly task: string;
  readonly verifier: string;
  readonly timeoutMs: number;
}
export interface Decision {
  readonly disposition: 'checked-pass' | 'checked-fail' | 'unreachable';
  readonly reason: string;
}
export interface Witness {
  readonly occurrence: string;
  readonly revision: string;
  readonly data: unknown;
}
export interface Comparison {
  readonly obligation: Obligation;
  readonly value: unknown;
  readonly evidence: Witness;
}
export interface Verifier {
  /** The meaning of a pass, fixed before generation. Omit for a shape check. */
  readonly shows?: 'support' | 'no-disagreement';
  /** Only for a comparison of every value below the obligation path. */
  readonly whole?: true;
  readonly key: string;
  /** Only these diagnostic codes may be saved. */
  readonly reasons: readonly string[];
  compare(input: Comparison, signal: AbortSignal): Decision | Promise<Decision>;
}
/**
 * Host policy for a single structured answer. Use non-sensitive identifiers and reason codes.
 * Change revision whenever the evidence, authority or comparison semantics change.
 * A route matches task, kind, scope and contract exactly. Missing evidence stays unverified.
 * Authorization and admission must return true synchronously. Check the occurrence when present.
 */
export interface VerificationSetup<T = unknown> {
  readonly task: string;
  readonly revision: string;
  readonly obligations: readonly Obligation[];
  readonly routes: readonly Route[];
  readonly verifiers: readonly Verifier[];
  /** Host authority remains independent of a verifier's proposed result. */
  allowed(obligation: Obligation, occurrence?: string): boolean;
  read(
    obligation: Obligation,
    context: AnswerValidationContext,
  ): Witness | undefined | Promise<Witness | undefined>;
  admit(input: Comparison, proposed: Decision): boolean;
  readonly base?: AnswerValidationOptions<T>;
  /** When true, a top-level answer field that no obligation names and no base check
   * compared leaves the report unverified (`undeclared-field`), so an answer carrying
   * unchecked content cannot read as verified. Only a check on the whole field counts:
   * its path is exactly `/<field>`. An answer that is not a plain object is unverified.
   * Default false.
   */
  readonly closed?: boolean;
}
