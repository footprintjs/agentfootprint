import { ownData } from '../../../lib/boundedJson.js';
import type {
  FindingAction,
  FindingRead,
  RecoveryContext,
  RecoveryDecision,
  RecoveryStrategy,
} from '../types.js';
import type { FindingTurn } from './dispatch.js';

type Decision = { readonly decision: RecoveryDecision; readonly next?: FindingRead };

// Never await a plugin, accept promise-shaped decisions or forward exception text.
// A rejected native Promise from a mistakenly async callback must still be observed.
function synchronous(value: unknown) {
  if (!value || typeof value !== 'object') return value;
  // The intrinsic recognizes native promises across realms without reading
  // arbitrary .then accessors on the policy's proposed action.
  try {
    void Promise.prototype.then.call(value, undefined, () => undefined);
  } catch {
    return value;
  }
  throw new TypeError('Expected a synchronous recovery decision.');
}

/** Automatic and pinned selection share the same applicability and read bounds. */
export function selectRecovery(
  turn: FindingTurn,
  context: RecoveryContext,
  proposed: FindingRead & { readonly action: FindingAction },
  mayInspect: () => boolean,
): Decision {
  const { request, receipt } = context;
  const override = turn.plan.recoveryOverrides?.find((pin) => pin.factId === request.id);
  const defaultRecovery = proposed.action;
  const strategyMode = override ? 'override' : 'auto';
  function decline(
    strategyOutcome: RecoveryDecision['strategyOutcome'],
    selected?: RecoveryStrategy,
  ): Decision {
    return {
      decision: {
        strategyMode,
        strategyOutcome,
        defaultRecovery,
        recovery: 'stop',
        ...(selected && { strategyId: selected.id, strategyVersion: selected.version }),
      },
    };
  }
  let winner: RecoveryStrategy | undefined;
  let tied = false;
  try {
    for (const entry of turn.strategies) {
      if (override && (entry.id !== override.strategy || entry.version !== override.version))
        continue;
      // Another callback may have withdrawn access or cancelled the turn.
      if (!mayInspect()) return decline('error');
      const matches = synchronous(entry.matches(context));
      if (typeof matches !== 'boolean') return decline('error');
      if (!matches) {
        if (override) return decline('inapplicable');
        continue;
      }
      if (!winner || entry.priority > winner.priority) {
        winner = entry;
        tied = false;
      } else if (entry.priority === winner.priority) tied = true;
    }
  } catch {
    return decline('error');
  }
  if (tied) return decline('ambiguous');
  if (!winner) {
    if (override) return decline('missing');
    return {
      next: proposed,
      decision: {
        strategyMode: 'builtin',
        strategyOutcome: 'selected',
        defaultRecovery,
        recovery: defaultRecovery,
      },
    };
  }

  const { id, version } = winner;
  const selected = {
    strategyMode,
    strategyOutcome: 'selected',
    strategyId: id,
    strategyVersion: version,
    defaultRecovery,
  } as const;
  let result: unknown;
  try {
    if (!mayInspect()) return decline('error', winner);
    result = synchronous(winner.choose(context));
  } catch {
    return decline('error', winner);
  }
  if (result === 'stop' || result === 'ask') return { decision: { ...selected, recovery: result } };
  let scope = proposed.scope;
  if (result !== 'default') {
    try {
      const choice = ownData(result, ['action', 'scope']);
      if (
        choice.action !== defaultRecovery ||
        typeof choice.scope !== 'string' ||
        !request.scopes.includes(choice.scope) ||
        (defaultRecovery === 'next-scope' ? choice.scope === receipt.scope : choice.scope !== scope)
      )
        return decline('invalid', winner);
      scope = choice.scope;
    } catch {
      return decline('invalid', winner);
    }
  }
  return {
    next: Object.freeze({ ...proposed, scope, recoveryStrategy: Object.freeze({ id, version }) }),
    decision: { ...selected, recovery: defaultRecovery },
  };
}
