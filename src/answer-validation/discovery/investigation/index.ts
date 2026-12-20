import { bindBasis } from './context/bindBasis.js';
import { session, type NativeFact } from './honesty/session.js';
import type { FindingHost, FindingPlan } from '../types.js';
import type { FindingInvestigation, FindingReviewReason, InvestigationBasis } from './types.js';

function synchronous<T>(result: T): T {
  if (result && typeof (result as { then?: unknown }).then === 'function') {
    void Promise.resolve(result).catch(() => undefined);
    throw new TypeError('Expected a synchronous investigation policy');
  }
  return result;
}

/** Bind all requested facts before the first read. A retained capability
 * stays inert until every fact passes the final access check. */
export function prepare(
  plan: FindingPlan,
  host: FindingHost,
  policy: FindingInvestigation,
  signal?: AbortSignal,
) {
  let released = false;
  let retired: FindingReviewReason | undefined;
  const bases: InvestigationBasis[] = [];
  let current = () => false;
  let guarded: FindingHost = host;
  try {
    const authorize = host.authorize.bind(host);
    const dispatch = host.dispatch.bind(host);
    const canUse = host.canUse.bind(host);
    const bind = policy.bind.bind(policy);
    const check = policy.current.bind(policy);
    const retain = policy.retain?.bind(policy);
    for (const request of plan.requests) {
      const basis = bindBasis(request, synchronous(bind(request)));
      if (!basis) throw new TypeError('Unbound investigation');
      bases.push(basis);
    }
    // Retire the capability on the first observed failure, even if the clock
    // moves back or the host later re-enables a previously revoked grant.
    const invalid = (): FindingReviewReason | undefined => {
      if (signal?.aborted) return 'cancelled';
      if (Date.now() >= plan.budget.deadlineMs) return 'deadline';
      return;
    };
    current = () => {
      if (retired) return false;
      try {
        retired = invalid();
        if (!retired) {
          const authorized = bases.every((b) => synchronous(check(b)) === true);
          retired ??= invalid() ?? (authorized ? undefined : 'access-revoked');
        }
      } catch {
        retired = 'review-failed';
      }
      return !retired;
    };
    guarded = {
      investigation: policy,
      authorize(read) {
        if (!current()) return;
        const grant = authorize(read);
        return current() ? grant : undefined;
      },
      dispatch(read, grant, abort) {
        if (!current()) throw new Error('Investigation withdrawn');
        return dispatch(read, grant, abort);
      },
      canUse(read, occurrence) {
        if (!current()) return false;
        try {
          const allowed = synchronous(canUse(read, occurrence)) === true;
          if (!current()) return false;
          if (!allowed && released) retired = 'access-revoked';
          return allowed;
        } catch {
          if (released) retired = 'review-failed';
          return false;
        }
      },
    };
    return {
      current,
      guarded,
      release(results: NativeFact[]) {
        try {
          if (!current()) return false;
          if (retain) {
            for (const [index, result] of results.entries()) {
              if (!current()) return false;
              const review = session(result, bases[index], () =>
                released && current() ? undefined : retired ?? 'not-released',
              );
              if (review) synchronous(retain(review));
            }
          }
          if (
            results.some(
              (result) => JSON.stringify(result.recheck()) !== JSON.stringify(result.field),
            ) ||
            !current()
          )
            return false;
          released = true;
          return true;
        } catch {
          return false;
        }
      },
    };
  } catch {
    return { current: () => false, guarded: host, release: () => false };
  }
}
