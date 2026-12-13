import type { TypedScope } from 'footprintjs';
import { RECEIPT_KEY } from '../../../lib/conventions.js';
import {
  observeUsageAttempts,
  type RequestSettlement,
} from '../../../provider-contract/requestObserver.js';
import type { LLMCallHooks, ReportedUsage } from '../../../provider-contract/types/provider.js';
import type { AgentState } from '../types.js';

const MAX_ATTEMPTS = 64;
const COUNTERS = ['input', 'output', 'cacheRead', 'cacheWrite', 'thinking'] as const;
type Counter = (typeof COUNTERS)[number];

export interface ModelUsageAttempt {
  /** One-based ordinal among this call's observed leaf attempts. */
  readonly ordinal: number;
  readonly provider: string | null;
  readonly model: string | null;
  readonly settlement: RequestSettlement | 'unsettled';
  /** Missing when this provider boundary did not substantiate any usage. */
  readonly reported?: ReportedUsage;
}

export interface CallUsageRecord {
  readonly attempts: readonly ModelUsageAttempt[];
  /** More attempt boundaries existed than the receipt could retain. */
  readonly truncated: boolean;
}

function label(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= 256 ? value : null;
}

function snapshot(value: unknown): ReportedUsage | undefined {
  if (value === null || typeof value !== 'object') return undefined;
  try {
    const read = (key: string): unknown => Object.getOwnPropertyDescriptor(value, key)?.value;
    const inputBasis = read('inputBasis');
    if (inputBasis !== 'fresh' && inputBasis !== 'total') return undefined;
    const counts: Partial<Record<Counter, number>> = {};
    for (const field of COUNTERS) {
      const count = read(field);
      if (typeof count === 'number' && Number.isSafeInteger(count) && count >= 0)
        counts[field] = count;
    }
    const model = label(read('model'));
    return {
      ...counts,
      inputBasis,
      final: read('final') === true,
      ...(model !== null && { model }),
    };
  } catch {
    return undefined;
  }
}

/** Read the bounded detached rows. A malformed stored record contributes no amounts. */
export function readCallUsage(record: CallUsageRecord | undefined): CallUsageRecord | undefined {
  if (!Array.isArray(record?.attempts) || record.attempts.length > MAX_ATTEMPTS) return undefined;
  const attempts: ModelUsageAttempt[] = [];
  const settlements = new Set(['response', 'no-response', 'failed', 'not-dispatched', 'unsettled']);
  for (const attempt of record.attempts) {
    if (!attempt || attempt.ordinal !== attempts.length + 1 || !settlements.has(attempt.settlement))
      return undefined;
    const reported =
      attempt.settlement === 'not-dispatched' || attempt.settlement === 'unsettled'
        ? undefined
        : snapshot(attempt.reported);
    attempts.push({
      ordinal: attempt.ordinal,
      provider: label(attempt.provider),
      model: label(attempt.model),
      settlement: attempt.settlement,
      ...(reported !== undefined && { reported }),
    });
  }
  return { attempts, truncated: record.truncated === true };
}

export function trackCallUsage(scope: TypedScope<AgentState>) {
  type Attempt = {
    provider: string | null;
    model: string | null;
    parent: Attempt | undefined;
    superseded: boolean;
    settlement: ModelUsageAttempt['settlement'];
    reported?: ReportedUsage;
  };
  const attempts = new Map<symbol, Attempt>();
  let truncated = false;
  return {
    hooks: (hooks: LLMCallHooks) =>
      observeUsageAttempts(hooks, (event) => {
        if (event.kind === 'settle') {
          const attempt = attempts.get(event.id);
          if (attempt !== undefined) {
            attempt.settlement = event.settlement;
            attempt.reported ??= event.responseUsage;
            // Only settlement received under the owning hooks can replace the
            // enclosing row. An outstanding child remains an unknown charge.
            for (let parent = attempt.parent; parent && !parent.superseded; parent = parent.parent)
              parent.superseded = true;
          }
          return undefined;
        }
        if (attempts.size >= MAX_ATTEMPTS) {
          truncated = true;
          return undefined;
        }
        const attempt: Attempt = {
          provider: label(event.provider),
          model: label(event.model),
          parent: event.parent === undefined ? undefined : attempts.get(event.parent),
          superseded: false,
          settlement: 'unsettled',
        };
        attempts.set(event.id, attempt);
        return (value) => {
          const report = snapshot(value);
          if (report?.model !== undefined) attempt.model = report.model;
          if (report !== undefined && COUNTERS.some((field) => report[field] !== undefined))
            attempt.reported = report;
        };
      }),
    finish() {
      const receipt = scope[RECEIPT_KEY];
      if (receipt === undefined) return;
      const rows: ModelUsageAttempt[] = [];
      for (const attempt of attempts.values()) {
        if (attempt.superseded) continue;
        const { provider, model, settlement } = attempt;
        const reported =
          settlement === 'not-dispatched' || settlement === 'unsettled'
            ? undefined
            : attempt.reported;
        rows.push({
          ordinal: rows.length + 1,
          provider,
          model: reported?.model ?? model,
          settlement,
          ...(reported !== undefined && { reported }),
        });
      }
      scope[RECEIPT_KEY] = { ...receipt, usage: { attempts: rows, truncated } };
    },
  };
}
