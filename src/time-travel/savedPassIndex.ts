/** A scoped, partial reader for direct ReAct passes. No root projection. */
import { isCommitBundle, type CommitBundle } from 'foottrace';
import { isArtifactRef } from '../artifacts/naming.js';
import { RECORDING_INDEX_ARTIFACT_KIND } from '../artifacts/recordingArtifact.js';
import type { ArtifactMeta } from '../artifacts/types.js';
import { PASS_ID, PASS_MODE } from '../core/agent/passMode.js';
import { jsonBytes, ownData } from '../lib/boundedJson.js';
import { STAGE_IDS, SUBFLOW_IDS } from '../lib/conventions.js';
import { isPlainObject, ownValue } from '../recorders/observability/recordingParts/format.js';
import { readLogAddress } from '../recorders/observability/recordingParts/invocations.js';
import {
  openSavedRecording,
  type SavedInvocation,
  type SavedRecording,
  type SavedRecordingArtifacts,
  type SavedRecordingUnavailable,
} from '../recorders/observability/recordingParts/open.js';
import { detachedTicket } from '../recorders/observability/recordingParts/source.js';
import {
  readLocated,
  type RecordedModelCall,
  type RecordedModelInput,
} from './servedInvocation.js';
import type { FoldSourceLike } from './keyedFold.js';

export interface SavedPassAddress {
  readonly engineRunId: string;
  readonly indexDigest: string;
  readonly passKey: string;
  readonly modelKey: string;
}

export interface SavedPassOptions {
  /** The host checks live permission for this scoped recording, including at delivery. */
  readonly authorized: () => boolean;
  readonly signal?: AbortSignal;
}

type Missing = {
  readonly status: 'unavailable';
  readonly reason:
    | SavedRecordingUnavailable['reason']
    | Extract<RecordedModelInput, { status: 'unavailable' }>['reason']
    | 'not-authorized'
    | 'not-pass-index'
    | 'index-changed';
};
export type SavedPass =
  | Missing
  | (Extract<RecordedModelInput, { status: 'ready' }> & {
      readonly scope: 'partial';
      readonly position: RecordedModelCall;
    });
export interface SavedPassIndex {
  readonly status: 'ready';
  readonly scope: 'partial';
  readonly passes: readonly SavedPassAddress[];
  readPass(address: SavedPassAddress): Promise<SavedPass>;
}

const unavailable = (reason: Missing['reason']): Missing =>
  Object.freeze({ status: 'unavailable', reason });
const modelId = PASS_ID + '/' + SUBFLOW_IDS.LLM_CALL;
const modelStage = modelId + '/' + STAGE_IDS.CALL_LLM;

// Apply the original viewer ceilings separately to the index and to a selection.
// This never cuts, samples or strips a value to make an over-budget record fit.
function bounded(value: unknown): boolean {
  let remaining = 200_000;
  function accept(v: unknown, depth: number): boolean {
    if (--remaining < 0 || depth > 100) return false;
    if (v !== null && typeof v === 'object') {
      if (Array.isArray(v))
        return v.length <= remaining && v.every((item) => accept(item, depth + 1));
      for (const k in v)
        if (Object.hasOwn(v, k) && !accept((v as Record<string, unknown>)[k], depth + 1))
          return false;
    }
    return true;
  }
  return accept(value, 0) && jsonBytes(value) <= 16 * 1024 * 1024;
}

function collect(saved: SavedRecording, indexDigest: string) {
  const engineRunId = saved.snapshotRunId;
  if (!saved.complete || saved.layout !== 'parts' || !engineRunId) return;
  const parents = new Map<string, SavedInvocation>();
  const children = new Map<string, SavedInvocation>();
  for (const row of saved.invocations) {
    if (row.subflowId === PASS_ID) {
      if (
        !row.recorded ||
        row.path.length !== 1 ||
        row.path[0] !== row.key ||
        !/^sf-react-pass#\d+$/.test(row.key)
      )
        return;
      parents.set(row.key, row);
    }
    if (row.subflowId === modelId) {
      const parent = row.path[0];
      if (
        !row.recorded ||
        !parent ||
        row.path.length !== 2 ||
        row.path[1] !== row.key ||
        children.has(parent) ||
        !/^sf-react-pass\/sf-llm-call#\d+$/.test(row.key)
      )
        return;
      children.set(parent, row);
    }
  }
  if (!parents.size || parents.size !== children.size || parents.size > 1000) return;
  const passes: SavedPassAddress[] = [];
  for (const passKey of parents.keys()) {
    const child = children.get(passKey);
    if (!child) return;
    passes.push(Object.freeze({ engineRunId, indexDigest, passKey, modelKey: child.key }));
  }
  return Object.freeze(passes);
}

function selected(passes: readonly SavedPassAddress[], candidate: unknown) {
  try {
    const row = ownData(candidate, ['engineRunId', 'indexDigest', 'passKey', 'modelKey']);
    return passes.find(
      (p) =>
        p.engineRunId === row.engineRunId &&
        p.indexDigest === row.indexDigest &&
        p.passKey === row.passKey &&
        p.modelKey === row.modelKey,
    );
  } catch {
    return undefined;
  }
}

function native(result: unknown, id: string, path: readonly string[]) {
  if (!isPlainObject(result) || ownValue(result, 'subflowId') !== id) return;
  const tree = ownValue(result, 'treeContext');
  if (!isPlainObject(tree)) return;
  const log = ownValue(tree, 'history');
  const location = readLogAddress(ownValue(tree, 'logAddress'));
  if (
    !Array.isArray(log) ||
    log.length > 1000 ||
    !log.every(isCommitBundle) ||
    !location ||
    location.drillPath.length !== path.length ||
    !path.every((k, i) => k === location.drillPath[i])
  )
    return;
  const context = ownValue(tree, 'globalContext');
  if (!isPlainObject(context)) return;
  return {
    tree: tree as FoldSourceLike,
    log: log as readonly CommitBundle[],
    logRunId: location.logRunId,
    context,
  };
}

function replay(selection: SavedPassAddress, parent: unknown, child: unknown): SavedPass {
  if (!bounded([parent, child])) return unavailable('too-large');
  const { passKey, modelKey, engineRunId } = selection;
  const invocationPath = Object.freeze([passKey, modelKey]);
  const run = native(parent, PASS_ID, [passKey]),
    call = native(child, modelId, invocationPath);
  if (
    !run ||
    !call ||
    run.logRunId !== call.logRunId ||
    ownValue(run.context, 'passMode') !== PASS_MODE ||
    !run.log.some((c) => c.stageId === modelId && c.runtimeStageId === modelKey)
  )
    return unavailable('address-mismatch');
  const commitIdx = call.log.findIndex((c) => c.stageId === modelStage);
  const runtimeStageId = call.log[commitIdx]?.runtimeStageId;
  if (
    !runtimeStageId ||
    call.log.some(
      (c, i) =>
        i !== commitIdx && (c.stageId === modelStage || c.runtimeStageId === runtimeStageId),
    )
  )
    return unavailable('not-model-call');
  const position = Object.freeze({
    engineRunId,
    logRunId: call.logRunId,
    invocationPath,
    commitIdx,
    runtimeStageId,
  });
  // The root policy marker is deliberately unopened. Always treat a redaction
  // placeholder as withheld and use the same fold and receipt gates as the full reader.
  const read = readLocated(
    position,
    { tree: call.tree, log: call.log.slice(0, commitIdx + 1) },
    run,
    modelKey,
    true,
  );
  if (read.status === 'unavailable') return read;
  const result = Object.freeze({ ...read, scope: 'partial' as const, position });
  return bounded(result) ? result : unavailable('too-large');
}

function current(ticket: ArtifactMeta, meta: ArtifactMeta | null): boolean {
  return (
    !!meta &&
    meta.ref === ticket.ref &&
    meta.kind === ticket.kind &&
    meta.bytes === ticket.bytes &&
    meta.digest === ticket.digest &&
    meta.mediaType === ticket.mediaType &&
    meta.origin?.runId === ticket.origin?.runId
  );
}

const denied = Symbol('recording authorization withdrawn');

/**
 * List the direct native passes on a saved recording filed in parts. Only the
 * index is fetched. Each selected call reads the exact two native invocation
 * parts again. No root or complete history is inferred. The host supplies an
 * already scoped artifact reader and a live permission check.
 */
export async function openSavedPassIndex(
  artifacts: SavedRecordingArtifacts,
  ref: string,
  options: SavedPassOptions,
): Promise<SavedPassIndex | Missing> {
  const { authorized, signal } = options;
  function grant() {
    signal?.throwIfAborted();
    if (authorized() !== true) throw denied;
  }
  async function checked<T>(read: () => Promise<T>): Promise<T> {
    grant();
    const value = await read();
    grant();
    return value;
  }
  try {
    if (!isArtifactRef(ref)) return unavailable('not-found');
    const meta = await checked(() => artifacts.head(ref));
    if (!meta) return unavailable('not-found');
    const ticket = detachedTicket(meta);
    if (ticket.ref !== ref || ticket.kind !== RECORDING_INDEX_ARTIFACT_KIND || !ticket.digest)
      return unavailable('not-pass-index');
    const gated: SavedRecordingArtifacts = {
      head: (id) => checked(() => artifacts.head(id)),
      get: (id) => checked(() => artifacts.get(id)),
    };
    // Pin the exact checked ticket before any retrieval. A replacement must
    // never make this index-only read follow a whole recording instead.
    const saved = await openSavedRecording(
      { ...gated, head: (id) => (id === ref ? Promise.resolve(ticket) : gated.head(id)) },
      ref,
      { signal },
    );
    if (saved.status === 'unavailable') return saved;
    const passes = collect(saved, ticket.digest);
    if (!passes) return unavailable('not-pass-index');
    if (!bounded(passes)) return unavailable('too-large');
    const stillCurrent = async () => current(ticket, await gated.head(ref));
    if (!(await stillCurrent())) return unavailable('index-changed');
    grant();
    return Object.freeze<SavedPassIndex>({
      status: 'ready',
      scope: 'partial',
      passes,
      async readPass(address) {
        try {
          grant();
          const row = selected(passes, address);
          if (!row) return unavailable('address-mismatch');
          if (!(await stillCurrent())) return unavailable('index-changed');
          const pass = await saved.readInvocation(row.passKey);
          if (pass.status === 'unavailable') return pass;
          const model = await saved.readInvocation(row.modelKey);
          if (model.status === 'unavailable') return model;
          const read = replay(row, pass.result, model.result);
          if (!(await stillCurrent())) return unavailable('index-changed');
          grant();
          return read;
        } catch (error) {
          if (error === denied) return unavailable('not-authorized');
          throw error;
        }
      },
    });
  } catch (error) {
    if (error === denied) return unavailable('not-authorized');
    throw error;
  }
}
