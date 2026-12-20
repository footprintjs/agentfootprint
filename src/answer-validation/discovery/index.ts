import { prepare } from './investigation/index.js';
import { knownAction } from './policy/recovery.js';
import { copyJson } from '../../lib/boundedJson.js';
import { bindStrategies } from './strategy.js';
import { count, readRequest } from './policy/contract.js';
import type { FindingHost, FindingPlan, FindingReport } from './types.js';

function bind(input: FindingPlan): FindingPlan {
  const plan = copyJson(input, 524288, true, 8) as FindingPlan;
  const { requests, budget, recovery = [], delivery = 'review' } = plan;
  if (
    !Array.isArray(requests) ||
    !requests.length ||
    requests.length > 32 ||
    requests.some((request) => !readRequest(request)) ||
    new Set(requests.map((r) => r.id)).size !== requests.length ||
    !count(budget.reads) ||
    !count(budget.cost) ||
    !count(budget.deadlineMs) ||
    !['review', 'strict'].includes(delivery) ||
    !Array.isArray(recovery) ||
    recovery.length > 6 ||
    new Set(recovery).size !== recovery.length ||
    recovery.some((action) => !knownAction(action))
  )
    throw new TypeError('Invalid finding plan');
  return plan;
}

/** One invocation per turn. The host binds all requested facts before the first authorized read. */
export async function findEvidence(
  input: FindingPlan,
  host: FindingHost,
  signal?: AbortSignal,
): Promise<FindingReport> {
  const plan = bind(input);
  const strategies = bindStrategies(plan, host);
  const policy = host.investigation;
  const review = policy === undefined ? undefined : prepare(plan, host, policy, signal);
  if (review && !review.current())
    return { delivery: 'withheld', fields: [], proofs: [], reads: 0, cost: 0 };
  const { turn } = await import('./flow/dispatch.js');
  const { runFact } = await import('./flow/chart.js');
  const shared = turn(plan, review?.guarded ?? host, signal, strategies);
  const results: Awaited<ReturnType<typeof runFact>>[] = [];
  for (const request of plan.requests) results.push(await runFact(shared, request));
  // A later lookup may change access, invalidate a reused occurrence or age an earlier result.
  const withheld = { delivery: 'withheld' as const, fields: [], proofs: [], ...shared.spent };
  const fields = results.map((result) => result.recheck());
  if (
    shared.invalid() ||
    signal?.aborted ||
    fields.some((field, i) => JSON.stringify(field) !== JSON.stringify(results[i].field)) ||
    fields.some((field, i) => field.reason === 'denied' && results[i].attempts.length > 0)
  )
    return withheld;
  const partial = fields.some((field) => field.status === 'unknown' || field.status === 'partial');
  const proofs = results.flatMap(({ proof }) => (proof ? [proof] : []));
  if (partial && plan.delivery === 'strict') return withheld;
  if (review && !review.release(results)) return withheld;
  return { delivery: partial ? 'review' : 'verified', fields, proofs, ...shared.spent };
}
