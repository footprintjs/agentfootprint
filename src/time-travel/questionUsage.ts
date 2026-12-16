import { parseRuntimeStageId } from 'foottrace';
import { PASS_ID } from '../core/agent/passMode.js';
import { STAGE_IDS, SUBFLOW_IDS } from '../lib/conventions.js';
import { stableJson } from '../lib/stableJson.js';
import { readCallUsage, type ModelUsageAttempt } from '../core/agent/receipt/usage.js';
import type { PricingTable, TokenKind } from '../provider-contract/types.js';
import { epochLocations, type EpochLocation } from './epochs.js';
import { readReceipt, receiptMatchesCall } from './servedView/recordReads.js';

export interface UsageRateCard {
  readonly table: PricingTable;
  readonly source: string;
  /** The date these rates took effect, as YYYY-MM-DD. */
  readonly effectiveDate: string;
}

export interface QuestionUsageOptions {
  /** Return the rate card for this exact provider route and model. */
  readonly rateCardFor?: (provider: string, model: string) => UsageRateCard | undefined;
}

export interface UsageSubtotal {
  readonly known: number | null;
  /** Counts incomplete observations, including attempts whose value is unavailable. */
  readonly incomplete: number;
}

export interface UsageEstimate {
  readonly knownUsd: number | null;
  readonly complete: boolean;
  readonly rateCard: {
    readonly name: string;
    readonly source: string;
    readonly effectiveDate: string;
  };
}

export interface QuestionUsageCall {
  readonly key: { readonly runId: string; readonly epoch: number };
  readonly attempts: readonly (ModelUsageAttempt & { readonly estimate?: UsageEstimate })[];
  readonly truncated: boolean;
}

export interface QuestionUsage {
  readonly calls: readonly QuestionUsageCall[];
  /** Selected legs without a call record, epochs without usage, or ambiguous call identities. */
  readonly unavailable: number;
  readonly tokens: {
    readonly inputTotal: UsageSubtotal;
    readonly freshInput: UsageSubtotal;
    readonly output: UsageSubtotal;
    readonly cacheRead: UsageSubtotal;
    readonly cacheWrite: UsageSubtotal;
    /** A reported breakdown of generation, never added to output. */
    readonly thinking: UsageSubtotal;
  };
  /** A rate-card estimate for the known portion, in USD. */
  readonly usd: UsageSubtotal;
}

function price(
  card: UsageRateCard,
  model: string,
  kind: TokenKind,
  tokens: number | undefined,
): number | undefined {
  if (tokens === undefined) return undefined;
  if (tokens === 0) return 0;
  try {
    const rate = card.table.pricePerToken(model, kind);
    if (Number.isFinite(rate) && rate >= 0 && Number.isFinite(rate * tokens)) return rate * tokens;
  } catch {
    // A host table may have no rate for a particular route or bucket.
  }
  return undefined;
}

function count(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function tokenBuckets(report: ModelUsageAttempt['reported']) {
  const input = count(report?.input);
  const cacheRead = count(report?.cacheRead);
  const cacheWrite = count(report?.cacheWrite);
  const cache =
    cacheRead !== undefined && cacheWrite !== undefined ? count(cacheRead + cacheWrite) : undefined;
  return {
    inputTotal:
      report?.inputBasis === 'total'
        ? input
        : report?.inputBasis === 'fresh' && input !== undefined && cache !== undefined
        ? count(input + cache)
        : undefined,
    freshInput:
      report?.inputBasis === 'fresh'
        ? input
        : report?.inputBasis === 'total' && input !== undefined && cache !== undefined
        ? count(input - cache)
        : undefined,
    output: count(report?.output),
    cacheRead,
    cacheWrite,
    thinking: count(report?.thinking),
  };
}

function estimate(
  attempt: ModelUsageAttempt,
  options: QuestionUsageOptions,
): UsageEstimate | undefined {
  const { provider, model, reported } = attempt;
  if (!provider || !model || reported === undefined) return undefined;
  const card = options.rateCardFor?.(provider, model);
  if (!card?.source || !/^\d{4}-\d{2}-\d{2}$/.test(card.effectiveDate)) return undefined;
  const effective = new Date(card.effectiveDate);
  if (
    !Number.isFinite(effective.valueOf()) ||
    effective.toISOString().slice(0, 10) !== card.effectiveDate
  )
    return undefined;
  const { freshInput, output, cacheRead, cacheWrite } = tokenBuckets(reported);
  // Inclusive input with no proved split cannot be priced as fresh input.
  const haveInputBasis = reported.inputBasis === 'fresh' || freshInput !== undefined;
  const charges = [
    price(card, model, 'input', freshInput),
    price(card, model, 'output', output),
    price(card, model, 'cacheRead', haveInputBasis ? cacheRead : undefined),
    price(card, model, 'cacheWrite', haveInputBasis ? cacheWrite : undefined),
  ];
  const known = charges.filter((usd): usd is number => usd !== undefined);
  const sum = known.reduce((total, usd) => total + usd, 0);
  return {
    knownUsd: known.length > 0 && Number.isFinite(sum) ? sum : null,
    complete: reported.final && known.length === charges.length && Number.isFinite(sum),
    rateCard: {
      name: card.table.name,
      source: card.source,
      effectiveDate: card.effectiveDate,
    },
  };
}

type MutableSubtotal = { known: number | null; incomplete: number };
function add(
  subtotal: MutableSubtotal,
  value: number | undefined,
  final: boolean,
  dollars = false,
) {
  const sum = value === undefined ? undefined : (subtotal.known ?? 0) + value;
  const valid = sum !== undefined && (dollars ? Number.isFinite(sum) : Number.isSafeInteger(sum));
  if (valid) subtotal.known = sum;
  if (!valid || !final) subtotal.incomplete++;
}

// Only a direct Agent owns (runId, epoch). Mounted siblings can reuse both.
// A whole pass adds one model mount beneath the pass, with no parent prefix.
function isDirectCall({ subflowScope, callRuntimeStageId }: EpochLocation): boolean {
  const owner = subflowScope ?? callRuntimeStageId;
  if (typeof owner !== 'string') return false;
  const { stageId, subflowPath } = parseRuntimeStageId(owner);
  if (subflowScope === undefined)
    return stageId === STAGE_IDS.CALL_LLM && subflowPath === undefined;
  return stageId === SUBFLOW_IDS.LLM_CALL && (subflowPath === undefined || subflowPath === PASS_ID);
}

function collect(sources: readonly unknown[]) {
  const rows = new Map<string, QuestionUsageCall | undefined>();
  let unavailable = 0;
  for (const source of sources) {
    const snapshot = (source as { snapshot?: unknown } | undefined)?.snapshot ?? source;
    const locations = epochLocations(snapshot).filter(isDirectCall);
    if (locations.length === 0) unavailable++;
    for (const location of locations) {
      const receipt = readReceipt(location).receipt;
      if (!receipt || !receiptMatchesCall(location, receipt.basis)) {
        unavailable++;
        continue;
      }
      const usage = readCallUsage(receipt.usage);
      if (usage === undefined) {
        unavailable++;
        continue;
      }
      const { runId, epoch } = receipt.basis;
      const key = JSON.stringify([runId, epoch]);
      const row: QuestionUsageCall = { key: { runId, epoch }, ...usage };
      if (!rows.has(key)) rows.set(key, row);
      else if (stableJson(rows.get(key)) !== stableJson(row)) rows.set(key, undefined);
    }
  }
  const calls: QuestionUsageCall[] = [];
  for (const row of rows.values()) {
    if (row === undefined) unavailable++;
    else calls.push(row);
  }
  return { calls, unavailable };
}

/**
 * Read the model usage retained for the question's explicitly selected Agent
 * recording legs. Pass native snapshots or saved recordings, while keeping
 * each question's owning roots together. Usage is observed at provider
 * attempts. Charges outside those boundaries and provider invoices are
 * unavailable. Missing values stay unknown and cost never affects the run.
 *
 * `incomplete: 0` refers only to observed calls. A composition root counts
 * as one unavailable leg. Supply a separate Agent recording if captured
 * independently. Mounted child calls and helper calls outside the owning
 * Agent's request receipts add no gap count.
 *
 * @example
 * ```ts
 * import { questionUsage } from 'agentfootprint/observe';
 * const receipt = questionUsage([agent.getLastSnapshot()]);
 * receipt.tokens.output;
 * ```
 */
export function questionUsage(
  sources: readonly unknown[],
  options: QuestionUsageOptions = {},
): QuestionUsage {
  const { calls, unavailable } = collect(sources);
  const missing = unavailable + calls.filter((call) => call.truncated).length;
  const subtotal = (): MutableSubtotal => ({ known: null, incomplete: missing });
  const tokens = {
    inputTotal: subtotal(),
    freshInput: subtotal(),
    output: subtotal(),
    cacheRead: subtotal(),
    cacheWrite: subtotal(),
    thinking: subtotal(),
  };
  const usd = subtotal();
  return {
    unavailable,
    tokens,
    usd,
    calls: calls.map((call) => ({
      ...call,
      attempts: call.attempts.map((attempt) => {
        if (attempt.settlement === 'not-dispatched') return attempt;
        const values = tokenBuckets(attempt.reported);
        for (const key of Object.keys(tokens) as (keyof typeof tokens)[])
          add(tokens[key], values[key], attempt.reported?.final === true);
        const amount = estimate(attempt, options);
        add(usd, amount?.knownUsd ?? undefined, amount?.complete === true, true);
        return amount === undefined ? attempt : { ...attempt, estimate: amount };
      }),
    })),
  };
}
