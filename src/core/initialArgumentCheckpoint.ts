import type { FlowchartCheckpoint } from 'footprintjs';
import { withCheckpointData } from '../redaction/privateCaller.js';

function omitChecks(state: Record<string, unknown>): Record<string, unknown> {
  if (!Object.hasOwn(state, 'initialArgumentAdmission')) return state;
  const descriptors = Object.getOwnPropertyDescriptors(state);
  delete descriptors.initialArgumentAdmission;
  return Object.create(Object.getPrototypeOf(state), descriptors) as Record<string, unknown>;
}

function omitSubflowChecks(states: FlowchartCheckpoint['subflowStates'] | undefined) {
  if (states === undefined) return states;
  const changes: Record<string, unknown> = Object.create(null);
  for (const [key, state] of Object.entries(states)) {
    const kept = omitChecks(state);
    if (kept !== state) changes[key] = kept;
  }
  return Object.keys(changes).length === 0 ? states : withCheckpointData(states, changes);
}

/** A served check belongs to its recording leg. It is never a continuation input. */
export function withoutPriorInitialArgumentChecks(
  checkpoint: FlowchartCheckpoint,
): FlowchartCheckpoint {
  const sharedState = omitChecks(checkpoint.sharedState);
  const subflowStates = omitSubflowChecks(checkpoint.subflowStates);
  const pendingPauses = checkpoint.pendingPauses?.map((pending) => {
    const kept = omitSubflowChecks(pending.subflowStates);
    return kept === pending.subflowStates
      ? pending
      : withCheckpointData(pending, { subflowStates: kept });
  });
  const changedPending = pendingPauses?.some(
    (pause, index) => pause !== checkpoint.pendingPauses?.[index],
  );
  if (
    sharedState === checkpoint.sharedState &&
    subflowStates === checkpoint.subflowStates &&
    !changedPending
  )
    return checkpoint;

  return withCheckpointData(checkpoint, {
    sharedState,
    ...(subflowStates !== undefined && { subflowStates }),
    ...(changedPending && { pendingPauses }),
  });
}
