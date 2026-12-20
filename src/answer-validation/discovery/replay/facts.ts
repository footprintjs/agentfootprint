import { copyJson, ownData } from '../../../lib/boundedJson.js';
import { stableJson } from '../../../lib/stableJson.js';
import { count, named } from '../policy/contract.js';
import type { FindingProofStep } from './types.js';

type Facts = FindingProofStep['facts'];

function required(ok: unknown): asserts ok {
  if (!ok) throw Error('Missing finding evidence');
}

function text(value: unknown): string {
  required(named(value));
  return value;
}

function observed(value: unknown): number | null {
  required(value === null || count(value));
  return value;
}

// Match the read stage's own write to its receipt. A later snapshot of the
// cumulative array must still contain exactly those prior observations.
function readFacts(writes: Record<string, unknown>, prior: Map<string, Facts>, scope: unknown) {
  const occurrence = text(writes.occurrence);
  const rows = copyJson(writes.attempts, 8192, true, 3);
  required(Array.isArray(rows) && rows.length === prior.size + 1 && !prior.has(occurrence));
  const seen = new Map<string, Facts>();
  for (const row of rows) {
    const data = ownData(row);
    const ref = text(data.occurrence);
    required(!seen.has(ref) && (data.outcome === 'returned' || data.outcome === 'failed'));
    const facts = {
      scope: text(data.scope),
      outcome: data.outcome,
      examined: observed(data.examined),
      matches: observed(data.matches),
      usable: observed(data.usable),
    };
    if (ref !== occurrence) required(stableJson(prior.get(ref)) === stableJson(facts));
    seen.set(ref, facts);
  }
  const facts = seen.get(occurrence);
  required(facts && facts.scope === scope);
  prior.set(occurrence, facts);
  return { occurrence, facts };
}

/** The projection is closed. Neither extra state nor narrative text can enter the model's view. */
export function captureFacts() {
  const prior = new Map<string, Facts>();
  const state: Record<string, unknown> = Object.create(null);
  return (
    stage: string,
    writes: Record<string, unknown>,
    decision?: string,
  ): {
    occurrence?: string;
    facts: Facts;
  } => {
    const patch = ownData(writes);
    Object.assign(state, patch);
    required((stage === 'dispatch' || stage === 'continue') === (decision !== undefined));
    switch (stage) {
      case 'bind': {
        const scopes = copyJson(patch.scopes, 32768, true, 2);
        required(
          Array.isArray(scopes) &&
            scopes.length &&
            scopes.length <= 32 &&
            scopes.every(named) &&
            new Set(scopes).size === scopes.length,
        );
        return { facts: { factId: text(patch.factId), revision: text(patch.revision), scopes } };
      }
      case 'plan':
        return {
          facts: {
            selection: text(patch.selection),
            ...(patch.strategy === ''
              ? {}
              : { strategy: text(patch.strategy), version: text(patch.version) }),
          },
        };
      case 'gate':
        required(typeof state.allowed === 'boolean');
        return { facts: { allowed: state.allowed, reason: text(state.gateReason) } };
      case 'dispatch':
        required(decision === (state.allowed ? 'read' : 'skip'));
        return { facts: { decision } };
      case 'read':
        if (patch.didRead === false) {
          const stop = text(patch.dispatchStop);
          required(!Object.hasOwn(patch, 'occurrence') && !Object.hasOwn(patch, 'attempts'));
          const { dispatchAttempted } = patch;
          required(typeof dispatchAttempted === 'boolean');
          return {
            facts: {
              didRead: false,
              stop,
              dispatchAttempted,
              receiptAccepted: false,
              execution: dispatchAttempted ? 'unknown' : 'not-dispatched',
            },
          };
        }
        required(state.didRead === true);
        return readFacts(patch, prior, state.nextScope);
      case 'skip':
        required(state.didRead === false);
        return { facts: { didRead: false } };
      case 'assess':
        return { facts: { gap: text(state.gap) } };
      case 'recover':
        required(typeof state.retry === 'boolean');
        if (Object.hasOwn(patch, 'route')) {
          const decision = ownData(patch.route, [
            'strategyMode',
            'strategyOutcome',
            'strategyId',
            'strategyVersion',
            'defaultRecovery',
            'recovery',
          ]);
          required(decision.recovery === state.recovery);
          return { facts: { ...decision, retry: state.retry } as Facts };
        }
        return { facts: { retry: state.retry, recovery: text(state.recovery) } };
      case 'continue':
        required(decision === (state.retry ? 'again' : 'finish'));
        return { facts: { decision } };
      case 'again':
        required(patch.continuing === true);
        return { facts: { continuing: true } };
      case 'finish':
        required(patch.finished === true);
        return { facts: { finished: true } };
      case 'verify': {
        const verdict = text(patch.verdict);
        required(['found', 'unknown', 'partial', 'absent-in-scope'].includes(verdict));
        return { facts: { verdict, reason: text(patch.verifiedReason) } };
      }
      case 'deliver':
        required(patch.answer === 'withheld' || patch.answer === state.verdict);
        return { facts: { answer: text(patch.answer) } };
      default:
        throw Error('Unknown finding step');
    }
  };
}
