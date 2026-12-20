import { armDeadline, linkedController, awaitUnder, throwIfAborted } from '../../../lib/abort.js';
import { boundTo } from '../policy/read.js';
import { copyJson } from '../../../lib/boundedJson.js';
import { named, count } from '../policy/contract.js';
import type { FindingReceipt } from '../policy/index.js';
import type {
  RecoveryStrategy,
  FindingRead,
  FindingPlan,
  FindingHost,
  FindingGrant,
  FindingStop,
} from '../types.js';

export interface Attempt {
  read: FindingRead;
  receipt: FindingReceipt;
  inputId: string;
}

export function permitted(host: FindingHost, { read, receipt }: Attempt): boolean {
  try {
    return receipt.authorized === true && host.canUse(read, receipt.occurrence) === true;
  } catch {
    return false;
  }
}

/** One serial reservation counter per invocation. No budget is refunded on an exception. */
export function turn(
  plan: FindingPlan,
  host: FindingHost,
  signal?: AbortSignal,
  strategies: readonly RecoveryStrategy[] = [],
) {
  const spent = { reads: 0, cost: 0 };
  const ids = new Set<string>();
  const { budget } = plan;
  let invalid = false;
  function guard(read: FindingRead, previous?: Attempt): FindingGrant | FindingStop {
    try {
      if (invalid) return 'invalid-result';
      if (signal?.aborted) return 'cancelled';
      if (Date.now() >= budget.deadlineMs) return 'expired';
      if (spent.reads >= budget.reads) return 'budget';
      if (previous && !permitted(host, previous)) return 'denied';
      const g = copyJson(host.authorize(read), 2048, true, 2) as FindingGrant;
      if (
        g.effects !== 'read' ||
        g.revision !== read.request.revision ||
        !named(g.inputId) ||
        !count(g.cost)
      )
        return 'denied';
      if (g.cost > budget.cost - spent.cost) return 'budget';
      if (previous && (previous.inputId === g.inputId) !== (read.action === 'retry-same-scope'))
        return 'repeated-input';
      return g;
    } catch {
      return 'denied';
    }
  }
  async function execute(
    read: FindingRead,
    approved: FindingGrant,
    previous?: Attempt,
  ): Promise<Attempt | { stop: FindingStop; dispatchAttempted: boolean }> {
    // This flag belongs to this invocation, not the turn's cumulative budget.
    let dispatchAttempted = false;
    const stopped = (stop: FindingStop) => ({ stop, dispatchAttempted });
    const grant = guard(read, previous);
    if (typeof grant === 'string') return stopped(grant);
    if (approved.inputId !== grant.inputId || approved.cost !== grant.cost)
      return stopped('denied');
    if (signal?.aborted) return stopped('cancelled');
    if (Date.now() >= budget.deadlineMs) return stopped('expired');
    const { controller, unlink } = linkedController(signal);
    const clear = armDeadline(
      controller,
      budget.deadlineMs - Date.now(),
      () => new Error('Finding expired'),
    );
    try {
      const raw = await awaitUnder(controller.signal, () => {
        const dispatch = host.dispatch;
        if (typeof dispatch !== 'function') throw new TypeError('Missing finding dispatcher');
        throwIfAborted(controller.signal);
        spent.reads++;
        spent.cost += grant.cost;
        dispatchAttempted = true;
        return Reflect.apply(dispatch, host, [read, grant, controller.signal]);
      });
      if (Date.now() >= budget.deadlineMs) return stopped('expired');
      const { resultId, inputId, receipt: r } = copyJson(raw, 65536, true, 10) as typeof raw;
      if (
        !named(resultId) ||
        ids.has(resultId) ||
        resultId !== r.occurrence ||
        grant.inputId !== inputId ||
        read.finder.tool !== r.tool ||
        read.scope !== r.scope ||
        !boundTo(read.request, r) ||
        !['returned', 'failed'].includes(r.outcome) ||
        [r.matches, r.examined, r.usable].some((n) => n !== undefined && !count(n))
      ) {
        invalid = true;
        return stopped('invalid-result');
      }
      ids.add(resultId);
      const attempt = { read, receipt: r, inputId };
      return permitted(host, attempt) ? attempt : stopped('denied');
    } catch {
      return stopped(
        signal?.aborted
          ? 'cancelled'
          : controller.signal.aborted || Date.now() >= budget.deadlineMs
          ? 'expired'
          : 'read-error',
      );
    } finally {
      clear();
      unlink();
    }
  }
  return { spent, guard, execute, host, plan, signal, strategies, invalid: () => invalid };
}
export type FindingTurn = ReturnType<typeof turn>;
