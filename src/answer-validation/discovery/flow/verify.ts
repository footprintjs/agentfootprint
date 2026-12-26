import { assessFinding } from '../policy/index.js';
import type {
  FindingReceipt,
  FinderSelection,
  FindingAssessment,
  FindingRequest,
} from '../policy/index.js';
import type { FindingField, FindingStop } from '../types.js';
import { permitted, type Attempt, type FindingTurn } from './dispatch.js';

// Same-snapshot repairs are replacement scans. An unsuccessful repair cannot erase a
// known partial, and a delta cannot pose as a complete replacement of that search.
function reconcile(request: FindingRequest, attempts: Attempt[], now: number) {
  const latest = new Map<string, FindingReceipt>();
  let gap: FindingAssessment | undefined;
  for (const { read, receipt: r } of attempts) {
    const prior = latest.get(r.scope);
    if (prior) {
      const scoped = { ...request, scopes: [r.scope] };
      const earlier = assessFinding(scoped, [prior], now);
      const later = assessFinding(scoped, [r], now);
      // The recovery action pins why this same-scope read was authorized.
      // Expiry can retire the old values but cannot shrink the coverage owed.
      // A direct match still answers an existential question.
      const replacement =
        read.action === 'read-missing-portion' ||
        read.action === 'find-inputs' ||
        read.action === 'refresh';
      const needsCoverage =
        replacement &&
        (later.status === 'absent-in-scope' ||
          (request.intent === 'measurement' &&
            (later.status === 'found' || later.status === 'partial')));
      if (earlier.status === 'partial' || needsCoverage) {
        const regressed =
          r.outcome === 'returned' &&
          r.identity === 'bound' &&
          ((r.matches ?? Infinity) < (prior.matches ?? 0) ||
            (r.examined ?? Infinity) < (prior.examined ?? 0) ||
            (r.usable ?? Infinity) < (prior.usable ?? 0));
        if (regressed || later.status === 'unknown') {
          gap = {
            status: earlier.status === 'partial' ? 'partial' : 'unknown',
            reason: regressed ? 'conflicting-evidence' : later.reason,
            recovery: 'stop',
            scope: r.scope,
          };
          continue;
        }
      }
    }
    latest.set(r.scope, r);
  }
  return { latest, decision: gap ?? assessFinding(request, [...latest.values()], now) };
}

export function check(
  request: FindingRequest,
  attempts: Attempt[],
  now: number,
): FindingAssessment {
  return reconcile(request, attempts, now).decision;
}

export function verify(
  turn: FindingTurn,
  request: FindingRequest,
  selected: FinderSelection,
  attempts: Attempt[],
  stopped?: FindingStop,
  unconfirmedScope?: string,
): FindingField {
  const id = request.id;
  // Use only the pinned app or user names. Catalog and receipt text cannot add a place.
  const scopes =
    request.origin === 'app' || request.origin === 'user-confirmed' ? request.scopes : [];
  const readScopes = scopes.filter((scope) => attempts.some((a) => a.read.scope === scope));
  const coverage = {
    readScopes,
    unreadScopes: scopes.filter(
      (scope) => scope !== unconfirmedScope && !readScopes.includes(scope),
    ),
    ...(unconfirmedScope && scopes.includes(unconfirmedScope) && { unconfirmedScope }),
  };
  const unknown = (reason: FindingField['reason']): FindingField => ({
    id,
    status: 'unknown',
    reason,
    observations: [],
    ...coverage,
  });
  if (selected.kind !== 'selected') return unknown(selected.reason);
  if (turn.invalid()) return unknown('invalid-result');
  if (turn.signal?.aborted) return unknown('cancelled');
  if (!attempts.every((a) => permitted(turn.host, a))) return unknown('denied');
  if (!attempts.length) return unknown(stopped ?? 'unavailable');
  const now = Date.now();
  const {
    latest: current,
    decision: { status, reason, scope },
  } = reconcile(request, attempts, now);
  const observations: FindingField['observations'][number][] = [];
  if (status === 'found' || status === 'partial') {
    for (const r of current.values()) {
      const result = assessFinding({ ...request, scopes: [r.scope] }, [r], now);
      if ((result.status === 'partial' || result.status === 'found') && r.matches !== undefined)
        observations.push({ scope: r.scope, matches: r.matches, usable: r.usable ?? null });
    }
  }
  return {
    id,
    status,
    reason,
    ...(stopped && { stopped }),
    observations,
    ...coverage,
    ...(scope && scopes.includes(scope) && { gapScope: scope }),
  };
}
