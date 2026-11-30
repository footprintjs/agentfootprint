import { readCallOccurrenceKey } from '../../../../../../lib/callOccurrence.js';
import { sameCompletedLog } from '../../../../turnEvidence/completedTurnScope.js';
import { isRecord, type RecordedTurn } from '../../../../turnEvidence/source.js';
import type { CommitAddress, DeliveredBinding } from './binding.js';
import { lastWriteIndex, setValue } from './commits.js';

const RECEIPT = 'codeExecutionReceipt';

export type ExecutionWitness =
  | { readonly kind: 'terminal-none'; readonly receipt: CommitAddress }
  | {
      readonly kind: 'dispatcher-exit';
      readonly receipt: CommitAddress;
      readonly exit: CommitAddress;
    };

function receiptBefore({ log, route }: DeliveredBinding) {
  const index = lastWriteIndex(log, route.commitIndex - 1, RECEIPT);
  return { index, value: setValue(log[index], RECEIPT) };
}

export function executionWitness(
  binding: DeliveredBinding,
  turn: RecordedTurn,
  finding: Readonly<Record<string, unknown>>,
): ExecutionWitness | undefined {
  const { log, route, engineRunId } = binding;
  const terminal = setValue(log[route.commitIndex], RECEIPT);
  const prior = receiptBefore(binding);
  if (!isRecord(terminal) || terminal.terminal !== true || !isRecord(prior.value)) return undefined;

  const positive = finding.claim === 'ran-code';
  const verified = finding.outcome === 'verified';
  const occurrence = readCallOccurrenceKey(finding);
  if (positive !== verified) {
    return terminal.status === 'none' &&
      prior.value.status === 'open' &&
      prior.value.terminal === undefined &&
      readCallOccurrenceKey(prior.value) === undefined &&
      occurrence === undefined &&
      readCallOccurrenceKey(terminal) === undefined
      ? { kind: 'terminal-none', receipt: route }
      : undefined;
  }
  if (
    terminal.status !== 'confirmed' ||
    prior.value.status !== 'confirmed' ||
    prior.value.terminal !== undefined ||
    typeof occurrence !== 'string' ||
    readCallOccurrenceKey(terminal) !== occurrence ||
    readCallOccurrenceKey(prior.value) !== occurrence
  )
    return undefined;

  const dispatch = log[prior.index];
  if (dispatch === undefined) return undefined;
  let exits = 0;
  for (const event of turn.events) {
    if (event.type !== 'agentfootprint.stream.tool_end' || !isRecord(event.payload)) continue;
    if (readCallOccurrenceKey(event.payload) !== occurrence) continue;
    const position = event.meta.sourcePosition;
    if (
      event.payload.entered !== true ||
      position?.engineRunId !== engineRunId ||
      !sameCompletedLog(position, route.logAddress) ||
      position.committedThroughIdx + 1 !== prior.index ||
      event.meta.runtimeStageId !== dispatch.runtimeStageId
    )
      return undefined;
    exits++;
  }
  return exits === 1
    ? {
        kind: 'dispatcher-exit',
        receipt: route,
        exit: {
          logAddress: route.logAddress,
          runtimeStageId: dispatch.runtimeStageId,
          commitIndex: prior.index,
        },
      }
    : undefined;
}
