import type { TypedScope } from 'footprintjs';
import { readCallOccurrenceKey, type CallOccurrenceKey } from '../../../lib/callOccurrence.js';
import { sha256Hex } from '../../../lib/sha256.js';
import type { Tool } from '../../../tools/tools.js';
import type { AgentState } from '../types.js';
import type { RecordedToolSettlement } from '../recordedCalls/settlement.js';

/** Both ends attest the same host proposal. No model or argument data is filed. */
export interface RetryProof {
  readonly retryProposal?: string;
  readonly retries?: CallOccurrenceKey;
}

function address(value: unknown): CallOccurrenceKey | undefined {
  const key = readCallOccurrenceKey({ callOccurrenceKey: value });
  if (typeof key !== 'string') return undefined;
  const [a, b, c, d, e] = key.split('.').map(Number);
  return Object.freeze([a, b, c, d, e] as const);
}

export function copyRetryProof(row: object): RetryProof {
  const retryProposal = Object.getOwnPropertyDescriptor(row, 'retryProposal')?.value;
  if (typeof retryProposal !== 'string' || !/^[a-f0-9]{64}$/u.test(retryProposal)) return {};
  const retries = address(Object.getOwnPropertyDescriptor(row, 'retries')?.value);
  return { retryProposal, ...(retries && { retries }) };
}

function failed(fact: RecordedToolSettlement | undefined) {
  return (
    fact?.outcome === 'failed' &&
    (fact.execution === 'threw' || (fact.execution === 'returned' && fact.delivery === 'native'))
  );
}

function sameBatch(a: CallOccurrenceKey, b: CallOccurrenceKey) {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
}

export function retryAtEntry(
  scope: TypedScope<AgentState>,
  tool: Tool,
  name: string,
  toolCallId: string,
  key: CallOccurrenceKey | undefined,
  runId?: string,
): RetryProof {
  if (!key || !('enteredToolCalls' in scope)) return {};
  try {
    const identify: Tool['retryIdentity'] = Object.getOwnPropertyDescriptor(
      tool,
      'retryIdentity',
    )?.value;
    if (typeof identify !== 'function') return {};
    const proof = identify({
      toolCallId,
      callOccurrenceKey: Object.freeze([...key] as const),
      ...(runId && { runId }),
    });
    if (!proof || typeof proof !== 'object') return {};
    const proposal = Object.getOwnPropertyDescriptor(proof, 'proposal')?.value;
    if (typeof proposal !== 'string' || proposal.length > 128 || !proposal.trim()) return {};
    const retryProposal = sha256Hex(JSON.stringify([name, proposal]));
    const retries = address(Object.getOwnPropertyDescriptor(proof, 'retries')?.value);
    if (!retries || sameBatch(key, retries)) return { retryProposal };
    const prior = retries.join('.');
    const entries = scope.$getValue('enteredToolCalls') as AgentState['enteredToolCalls'];
    const settled = scope.$getValue('settledToolCalls') as AgentState['settledToolCalls'];
    const matches = entries?.filter((row) => readCallOccurrenceKey(row) === prior);
    const previous = settled?.filter((row) => readCallOccurrenceKey(row) === prior);
    if (
      matches?.length !== 1 ||
      matches[0].retryProposal !== retryProposal ||
      previous?.length !== 1 ||
      !failed(previous[0])
    )
      return { retryProposal };
    return { retryProposal, retries };
  } catch {
    // An unavailable attestation cannot authorize recovery or change execution.
    return {};
  }
}

export function recoveredCalls(
  entries: readonly { key: string; proof: RetryProof }[],
  settlements: ReadonlyMap<string, { index: number; fact: RecordedToolSettlement }>,
): ReadonlySet<string> {
  const earlier = new Map<string, string>();
  const recovered = new Set<string>();
  for (const {
    key,
    proof: { retryProposal, retries },
  } of entries) {
    if (!retryProposal) continue;
    const current = settlements.get(key);
    if (!current) continue;
    if (retries && !sameBatch(current.fact.callOccurrenceKey, retries)) {
      const prior = retries.join('.');
      const before = settlements.get(prior);
      const { fact } = current;
      if (
        earlier.get(prior) === retryProposal &&
        before &&
        before.index < current.index &&
        failed(before.fact) &&
        fact.execution === 'returned' &&
        fact.delivery === 'native' &&
        !fact.outcome &&
        !fact.reportedStatus &&
        !fact.empty &&
        !fact.gap
      )
        recovered.add(prior);
    }
    earlier.set(key, retryProposal);
  }
  return recovered;
}
