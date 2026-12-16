import type { CombinedRecorder } from 'footprintjs';
import { branch, decisionFrom, transport, type NativeDecision } from './projection.js';

export type { NativeDecision } from './projection.js';

/** A bounded projection of delivered events for one executor leg. */
export interface DecisionTrace {
  readonly runId?: string;
  readonly end: 'open' | 'ended' | 'failed' | 'incomplete';
  readonly rows: readonly NativeDecision[];
  /** Count excludes anything that never reached this observer. */
  readonly omitted: number;
}

export type DecisionRecorder = CombinedRecorder & { read(): DecisionTrace };

/**
 * Attach with .watch(). Use one instance per runner. Read after draining
 * deferred observers and save the returned value before a new leg starts.
 * Rows describe delivered observations, never authorization or proof of delivery.
 */
export function decisionRecorder(limit = 128): DecisionRecorder {
  if (!Number.isInteger(limit) || limit < 1 || limit > 1024)
    throw new RangeError('Choose a decision limit from 1 to 1024.');
  let runId: string | undefined;
  let end: DecisionTrace['end'] = 'open';
  let omitted = 0;
  let rows: NativeDecision[] = [];
  function reset(id?: string) {
    rows = [];
    omitted = 0;
    runId = id;
    end = 'open';
  }
  function seal(id: string | undefined, state: 'failed' | 'ended') {
    end = runId && runId === id && end === 'open' ? state : 'incomplete';
  }
  function add(id: string | undefined, row: NativeDecision | undefined) {
    if (!row) return;
    if (!runId || id !== runId || end !== 'open') {
      omitted++;
      end = 'incomplete';
      return;
    }
    if (
      rows.length === limit ||
      row.stage.length > 512 ||
      (row.series?.length ?? 0) > 600 ||
      (row.logRunId?.length ?? 0) > 256 ||
      (row.drillPath?.length ?? 0) > 32 ||
      row.drillPath?.some((p) => p.length > 256)
    ) {
      omitted++;
      return;
    }
    rows.push(Object.freeze(row));
  }
  const read = (): DecisionTrace =>
    Object.freeze({ ...(runId && { runId }), end, omitted, rows: Object.freeze(rows.slice()) });
  return {
    id: 'agentfootprint.native-decisions',
    onRunStart: (e) => reset(e.traversalContext?.runId),
    onRunEnd: (e) => seal(e.traversalContext?.runId, 'ended'),
    onRunFailed: (e) => seal(e.traversalContext?.runId, 'failed'),
    onAttempt: (e) => add(e.traversalContext?.runId, transport(e)),
    onDecision: (e) => add(e.traversalContext?.runId, branch(e)),
    onEmit: (e) => add(e.sourcePosition?.runId, decisionFrom(e)),
    read,
    toSnapshot: () => ({
      name: 'NativeDecisions',
      description:
        'Delivered decisions in this execution leg. Omitted counts only local omissions.',
      preferredOperation: 'translate' as const,
      data: read(),
      meta: { version: 1 },
    }),
    clear: () => reset(),
  };
}
