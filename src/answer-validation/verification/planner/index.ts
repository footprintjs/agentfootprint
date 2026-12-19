import { copyJson, ownData } from '../../../lib/boundedJson.js';
import { checkProjection } from '../fields/enrollment.js';
import type { Obligation, VerificationSetup } from '../types.js';

/** The host owns this catalogue and the meaning of each whole-question shortcut. */
export interface VerificationCatalog<T = unknown> {
  /** Existing setup. Its obligations are mandatory for every choice. */
  readonly setup: Omit<VerificationSetup<T>, 'obligations' | 'closed'> & {
    readonly obligations?: readonly Obligation[];
  };
  /** Include every required comparison, including age and provenance where appropriate. */
  readonly goals: readonly { readonly id: string; readonly checks: readonly Obligation[] }[];
  /** Exact questions in the host's narrow vocabulary. No substring matching. */
  readonly questions?: readonly { readonly text: string; readonly goals: readonly string[] }[];
}

/** Never accept the authority tag from an untrusted model or client. */
export type VerificationRequest =
  | {
      readonly source: 'app' | 'user-confirmed' | 'model-proposed';
      readonly goals: readonly string[];
    }
  | { readonly source: 'question'; readonly text: string };

/** A clarification cannot be passed to the builder. Confirm the whole list on a fresh request. */
export type VerificationPlan<T = unknown> =
  | {
      readonly kind: 'ask';
      readonly reason: 'confirm-list' | 'unknown-goal' | 'unknown-question';
      readonly goals: readonly string[];
    }
  | {
      readonly kind: 'ready';
      readonly source: 'app' | 'user-confirmed';
      readonly goals: readonly string[];
      readonly setup: VerificationSetup<T>;
    };

function requireValid(condition: unknown): asserts condition {
  if (!condition) throw new Error('Invalid or ambiguous verification catalogue.');
}

function ask(
  reason: Extract<VerificationPlan, { kind: 'ask' }>['reason'],
  goals: readonly string[] = [],
) {
  return Object.freeze({ kind: 'ask' as const, reason, goals: Object.freeze([...goals]) });
}

/**
 * Select the required comparisons before an answer exists. Only a host-defined
 * whole request or a confirmed list may arm a plan. Pass the returned setup to
 * .answerVerification() so the ordinary route, permission and resume checks apply.
 */
export function planAnswerVerification<T>(
  catalog: VerificationCatalog<T>,
  request: VerificationRequest,
): VerificationPlan<T> {
  const host = ownData(catalog, ['setup', 'goals', 'questions']);
  const original = ownData(host.setup, [
    'task',
    'revision',
    'routes',
    'obligations',
    'allowed',
    'read',
    'admit',
    'verifiers',
    'closed',
    'base',
  ]) as unknown as VerificationCatalog<T>['setup'];
  const entries = copyJson(host.goals, 131072, true, 6) as VerificationCatalog['goals'];
  requireValid(Array.isArray(entries) && entries.length > 0 && entries.length <= 128);
  const table = new Map<string, readonly Obligation[]>();
  for (const entry of entries) {
    const { id, checks } = ownData(entry, ['id', 'checks']);
    requireValid(
      typeof id === 'string' && /^[A-Za-z][A-Za-z0-9_./-]{0,47}$/u.test(id) && !table.has(id),
    );
    requireValid(Array.isArray(checks) && checks.length > 0 && checks.length <= 32);
    table.set(id, entry.checks);
  }
  function recognized(ids: readonly string[]) {
    return (
      Array.isArray(ids) &&
      ids.length > 0 &&
      ids.length <= 32 &&
      new Set(ids).size === ids.length &&
      ids.every((id) => table.has(id))
    );
  }
  const shortcuts = new Map<string, readonly string[]>();
  const rows = copyJson(host.questions ?? [], 65536, true, 5) as NonNullable<
    VerificationCatalog['questions']
  >;
  requireValid(Array.isArray(rows) && rows.length <= 256);
  for (const row of rows) {
    const { text } = ownData(row, ['text', 'goals']);
    requireValid(
      typeof text === 'string' && !!text.trim() && !shortcuts.has(text) && recognized(row.goals),
    );
    shortcuts.set(text, row.goals);
  }
  const input = copyJson(request, 16384, true, 4) as VerificationRequest;
  const question = input.source === 'question';
  ownData(input, question ? ['source', 'text'] : ['source', 'goals']);
  const ids = question ? shortcuts.get(input.text) : input.goals;
  if (!ids || !recognized(ids)) return ask(question ? 'unknown-question' : 'unknown-goal');
  if (input.source === 'model-proposed') return ask('confirm-list', ids);
  requireValid(question || input.source === 'app' || input.source === 'user-confirmed');
  const required = copyJson(original.obligations ?? [], 32768, true, 4) as readonly Obligation[];
  requireValid(Array.isArray(required));
  const checks = new Map<string, Obligation>();
  for (const check of [...required, ...ids.flatMap((id) => table.get(id) ?? [])]) {
    ownData(check, ['id', 'path', 'kind', 'scope', 'contract']);
    const previous = checks.get(check.id);
    requireValid(
      !previous ||
        (previous.path === check.path &&
          previous.kind === check.kind &&
          previous.scope === check.scope &&
          previous.contract === check.contract),
    );
    checks.set(check.id, check);
  }
  requireValid(checks.size <= 32);
  // Pre-enrolled tool and observation plans seal the comparison roles by
  // identity. An unchanged frozen list keeps that proof. Never reseal edits.
  const pinned = original.obligations;
  const intact =
    pinned &&
    pinned.length === checks.size &&
    Object.isFrozen(pinned) &&
    pinned.every((row) => Object.isFrozen(row));
  const setup = Object.freeze({
    ...original,
    closed: true,
    obligations: intact ? pinned : Object.freeze([...checks.values()]),
  });
  checkProjection(setup);
  return Object.freeze({
    kind: 'ready',
    source: question ? 'app' : input.source,
    goals: ids,
    setup,
  });
}
