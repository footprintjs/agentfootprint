import { inspectInputs } from './inputs.js';
import { indexedArtifacts } from './display.js';
import { copyJson } from '../../lib/boundedJson.js';
import { MAX_COMMITS } from '../../recorders/observability/indexedCause/capture.js';
import {
  type RecordedCauseInput,
  takeRecordedCause,
} from '../../recorders/observability/indexedCause/filing.js';
import { revisionFor, ticketOf } from '../../recorders/observability/indexedCause/ticket.js';
import type {
  IndexRecordedCauseResult,
  IndexedCauseGap,
  OpenIndexedCauseOptions,
  OpenIndexedCauseResult,
  RecordedCauseDatabase,
  RecordedCauseRef,
  RecordedCauseTarget,
} from './types.js';

async function peer() {
  try {
    const api = await import('./peer.js');
    if (
      typeof api.writeSqliteCommitIndex === 'function' &&
      typeof api.openSqliteCommitIndex === 'function' &&
      typeof api.createStoredCommitRecordGraph === 'function'
    )
      return api;
  } catch {
    /* An older peer can still use its existing recording readers. */
  }
  return undefined;
}

const unknown = (reason: IndexedCauseGap['reason']): IndexedCauseGap => ({
  status: 'unknown',
  reason,
});

/** Index the native root once inside the awaited onCauseReady hook.
 * Retain the receipt privately. The database and its retention are host-owned. */
export async function indexRecordedCause(
  input: RecordedCauseInput,
  options: {
    readonly db: RecordedCauseDatabase;
    /** One host-selected root field. Keep any returned names private with the receipt. */
    readonly inspectInputsOf?: string;
  },
): Promise<IndexRecordedCauseResult> {
  const root = takeRecordedCause(input);
  if (!root) return unknown('invalid-data');
  try {
    const { db, inspectInputsOf } = options;
    const api = await peer();
    if (!api) return unknown('unsupported');
    const revision = await revisionFor(input.scope, input.ticket, root.address.logRunId);
    const ref = await api.writeSqliteCommitIndex(db, root, revision, {
      maxCommits: MAX_COMMITS,
      maxFields: 200_000,
    });
    const inputs =
      inspectInputsOf === undefined ? undefined : inspectInputs(root.commitLog, inspectInputsOf);
    return { status: 'ready', ref, ...(inputs && { inputs }) };
  } catch {
    return unknown('unavailable');
  }
}

/** Bind a current authorized recording to its exact index. No evidence is
 * loaded until a permitted coordinate is requested. Missing or stale pages
 * remain gaps. Neither the receipt nor the database grants read access. */
export async function openIndexedCause(
  options: OpenIndexedCauseOptions,
): Promise<OpenIndexedCauseResult> {
  try {
    const { db, scope, ticket, permit, maxEdgesPerNode = 8 } = options;
    const ref = copyJson(options.ref, 8192, true, 6) as RecordedCauseRef;
    const { address, revision, commits } = ref;
    if (
      typeof permit !== 'function' ||
      !Number.isSafeInteger(maxEdgesPerNode) ||
      maxEdgesPerNode < 1 ||
      maxEdgesPerNode > 64 ||
      !Array.isArray(address.drillPath) ||
      address.drillPath.length !== 0 ||
      typeof address.logRunId !== 'string' ||
      !address.logRunId.length ||
      address.logRunId.length > 128 ||
      !Number.isSafeInteger(commits) ||
      commits < 1 ||
      commits > MAX_COMMITS
    )
      return unknown('invalid-data');
    if (revision !== (await revisionFor(scope, ticketOf(ticket), address.logRunId)))
      return unknown('stale');
    const api = await peer();
    if (!api) return unknown('unsupported');
    const host = api.openSqliteCommitIndex(
      db,
      ref,
      (request, context) =>
        request.revision === revision &&
        request.address.logRunId === address.logRunId &&
        request.address.drillPath.length === 0 &&
        !context.signal.aborted &&
        permit(request, context) === true,
    );
    const graph = api.createStoredCommitRecordGraph(host, {
      maxCommits: MAX_COMMITS,
      maxEdges: maxEdgesPerNode,
    });
    return {
      status: 'ready',
      cause: indexedArtifacts(graph),
      async latestWriter(key, signal): Promise<RecordedCauseTarget> {
        if (signal?.aborted) return unknown('cancelled');
        try {
          const context = Object.freeze({ signal: signal ?? new AbortController().signal });
          const owner = Object.freeze({ address, revision });
          const request = Object.freeze({ ...owner, before: commits, key });
          const { writer } = await host.loadWriter(request, context);
          if (context.signal.aborted) return unknown('cancelled');
          // A scope grant can expire independently of a writer or field grant
          // while a verified lookup is being delivered to this caller.
          if (!host.permit(request, context) || !host.permit(owner, context))
            return unknown('unavailable');
          if (!writer) return unknown('not-collected');
          const commit = Object.freeze({ ...owner, ...writer });
          const target = Object.freeze({ ...commit, key });
          if (
            !host.permit(commit, context) ||
            !host.permit(target, context) ||
            !host.permit(owner, context) ||
            context.signal.aborted
          )
            return unknown('unavailable');
          const nodeId = graph.nodeId(address, { ...writer, key });
          return nodeId === 'record:invalid' || nodeId.length > 2048
            ? unknown('invalid-data')
            : { status: 'ready', nodeId };
        } catch {
          return unknown(signal?.aborted ? 'cancelled' : 'unavailable');
        }
      },
    };
  } catch {
    return unknown('invalid-data');
  }
}
