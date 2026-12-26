import { copyJson, ownData } from '../../../lib/boundedJson.js';
import { sha256Hex } from '../../../lib/sha256.js';
import { stableJson } from '../../../lib/stableJson.js';
import type { AnswerToolCallsView } from '../../types.js';
import { hostReadMatches } from './live.js';
import type { SearchField } from './search.js';
import type { VerificationSetup } from '../types.js';

/** @inline */
export type Source =
  | { readonly mode: 'tool'; readonly name: string }
  | { readonly mode: 'parent'; readonly occurrence: string };

/** @inline */
export interface ToolFieldReceipt {
  readonly occurrence: string;
  readonly revision: string;
  readonly values: Readonly<Record<string, unknown>>;
}

export interface Authority {
  /** Change this when the data, access grant or meaning of the fields changes. */
  readonly revision: string;
  /** Select one successful named call here or authorize an exact parent call in a tool-free child. */
  readonly source: Source;
  /** Recheck the current grant and the occurrence, when supplied. Return true synchronously. */
  allowed(occurrence?: string): boolean;
  /** Read the current call's projected values once per validation. Honor cancellation and
   * return undefined when unavailable. Keep the values within 128 KiB of JSON.
   * With projection 'served', confirm the authorized occurrence and revision
   * here. Pass an empty values object. The verifier ignores its contents.
   */
  read(
    occurrence: string,
    signal: AbortSignal,
  ): ToolFieldReceipt | undefined | Promise<ToolFieldReceipt | undefined>;
}

export function occurrenceOf(source: Source, { complete, calls }: AnswerToolCallsView) {
  if (!complete) return;
  if (source.mode === 'parent') return calls.length ? undefined : source.occurrence;
  const matches = calls.filter((call) => call.name === source.name);
  if (matches.length !== 1 || matches[0].outcome !== 'ok') return;
  const { callId } = matches[0];
  if (callId.trim() && calls.filter((call) => call.callId === callId).length === 1) return callId;
  return undefined;
}

function sourceSelector(input: Source, searches?: readonly SearchField[]) {
  const source = ownData(input, ['mode', 'name', 'occurrence']);
  const { mode } = source;
  const key = mode === 'tool' ? source.name : mode === 'parent' ? source.occurrence : undefined;
  if (
    Object.keys(source).length !== 2 ||
    typeof key !== 'string' ||
    key.length > 256 ||
    !key.trim()
  )
    throw new Error('Invalid tool field source.');
  // A checkpoint must not resume with a different tool or parent. Split the
  // digest between the two bounded selectors, keeping actual IDs out of reports.
  // The host may rebuild the same request with its keys in another order.
  const request = stableJson([mode, key, ...(searches ? [searches] : [])]);
  if (!request) throw new Error('Invalid tool field source.');
  const digest = sha256Hex(request);
  return {
    source: source as unknown as Source,
    selector: { scope: 'source.' + digest.slice(0, 32), contract: 'fields.' + digest.slice(32) },
  };
}

export function fieldSource(
  { source: input, allowed, read, revision }: Authority,
  searches?: readonly SearchField[],
) {
  const { source, selector } = sourceSelector(input, searches);
  if (typeof allowed !== 'function' || typeof read !== 'function')
    throw new Error('Missing tool field authority.');
  async function resolve(occurrence: string, signal: AbortSignal) {
    const raw = await read(occurrence, signal);
    if (!raw || signal.aborted || allowed(occurrence) !== true) return;
    const receipt = ownData(raw, ['occurrence', 'revision', 'values']);
    if (receipt.occurrence !== occurrence || receipt.revision !== revision) return;
    return ownData(copyJson(receipt.values, 128 * 1024, true));
  }

  // Validation creates a distinct frozen toolCalls view even for an empty
  // child. All sibling slots in that one validation share the same snapshot.
  const snapshots = new WeakMap<AnswerToolCallsView, ReturnType<typeof resolve>>();
  const witness: VerificationSetup['read'] = async ({ id }, { toolCalls, signal }) => {
    const occurrence = occurrenceOf(source, toolCalls);
    if (
      !occurrence ||
      (searches &&
        !hostReadMatches(
          toolCalls,
          occurrence,
          searches.some((f) => f.key === id),
        )) ||
      allowed(occurrence) !== true ||
      signal.aborted
    )
      return;
    let pending = snapshots.get(toolCalls);
    if (!pending) {
      pending = resolve(occurrence, signal);
      snapshots.set(toolCalls, pending);
    }
    const values = await pending;
    if (values && Object.hasOwn(values, id)) return { occurrence, revision, data: values[id] };
    return undefined;
  };
  return { source, selector, witness };
}
