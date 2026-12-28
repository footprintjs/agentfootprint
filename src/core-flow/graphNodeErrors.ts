/**
 * Which node of a graph failed first, and the one sentence that says so.
 * `Graph.ts` keeps one map of these per run.
 */
import { failedChildren, type StageReads } from './childOutcome.js';

/**
 * A node's first failure. `raw` is the ORIGINAL thrown value, used to
 * correlate a raw rejection back to its node by identity; `message` is the
 * bare reason (no `TypeError:` prefix) printed in the attributed error.
 */
export interface NodeErrorRecord {
  readonly message: string;
  readonly raw: unknown;
}

/**
 * The one sentence every node failure is reported with, whatever mount the
 * level used. A graph has two mount paths — a fork for concurrent levels, a
 * sequential mount for single-node ones — and footprintjs surfaces failures
 * differently through each (a fork child's error is swallowed into absence;
 * a sequential child's rejects the run raw). Consumers should not have to
 * know which one they got, so both are reported like this.
 */
export function nodeFailureMessage(graphId: string, nodeId: string, reason: string): string {
  return `graph '${graphId}': node '${nodeId}' failed: ${reason}`;
}

/** The error a level join ends the graph with: which of its nodes failed, and why, as far as that is known. */
export function levelFailure(
  scope: StageReads,
  graphId: string,
  levelIndex: number,
  failedIds: readonly string[],
  errors: ReadonlyMap<string, NodeErrorRecord>,
): Error {
  const reasonFor = (id: string): string => errors.get(id)?.message ?? 'unknown error';
  const [first = ''] = failedIds;
  const details = failedIds.map((id) => `  ${id}: ${reasonFor(id)}`).join('\n');
  return failedChildren(
    scope,
    failedIds.length === 1
      ? nodeFailureMessage(graphId, first, reasonFor(first))
      : `graph '${graphId}': ${failedIds.length} nodes failed in level ${levelIndex}:\n${details}`,
    failedIds,
    errors,
  );
}

/** Keep the first mapper failure for the level join or raw rejection. */
export function rememberNodeFailure(
  errors: Map<string, NodeErrorRecord>,
  nodeId: string,
  error: unknown,
): void {
  if (errors.has(nodeId)) return;
  errors.set(nodeId, {
    message: error instanceof Error ? error.message : String(error),
    raw: error,
  });
}
