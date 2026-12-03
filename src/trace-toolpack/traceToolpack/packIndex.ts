import type { CommitBundle, HonestyCode } from 'foottrace';
import type { StageSnapshot } from 'footprintjs/advanced';
import type { TraceToolpackArtifacts } from '../types.js';
import { stageListRows } from './stageList.js';
import { recordedStageReads, type RecordedStageReads } from '../recordedStageReads.js';
import { WITHOUT_SUBFLOW_DOOR } from './artifactFacts.js';
import { subflowResultsOf, homeMountOf } from '../subflowRecords.js';

// ── Internal index over the artifacts (built once per factory call) ───────

interface StageGroup {
  /** The stage part of the runtimeStageId (path-prefixed stageId). */
  stagePart: string;
  ids: string[];
  name?: string;
  description?: string;
  isDecider: boolean;
  isSubflow: boolean;
  errorIds: string[];
}

interface ToolpackIndex {
  commitLog: CommitBundle[];
  /** runtimeStageId → first commit array index. */
  firstIdxOf: Map<string, number>;
  /** runtimeStageId → last commit array index (double-commits possible). */
  lastIdxOf: Map<string, number>;
  /** runtimeStageId → all bundles for that step. */
  bundlesOf: Map<string, CommitBundle[]>;
  /** runtimeStageId → execution-tree node (name/description/reads/errors). */
  nodes: Map<string, StageSnapshot>;
  /** Recorded read names for the indexed occurrence. */
  keysReadOf: (id: string) => string[];
  /** Tree-walk order ≈ execution order; the id universe for navigation. */
  orderedIds: string[];
  /** stage part → ids, for unknown-id suggestions. */
  idsByStagePart: Map<string, string[]>;
  /** Every path the commit log ever wrote (engine DELIM form). */
  knownPaths: Set<string>;
  /** Distinct stages in first-execution order. */
  groups: StageGroup[];
  /** True when at least one step recorded tracked reads. */
  hasReadTracking: boolean;
  /** Occurrences for which only a subset of recorded read names could be admitted. */
  incompleteReadStages: ReadonlySet<string>;
  /** Explicit gap when the execution tree list could not be read. */
  stageTreeGap: string | undefined;
  /** Steps with `$error` entries: where things went wrong. */
  errorSteps: { id: string; keys: string[] }[];
  /** Count of steps that consumed untracked sources (args/env/silent). */
  untrackedStepCount: number;
  /** The log's fold base (`RuntimeSnapshot.initialState`), for the value basis. */
  initialState: Record<string, unknown> | undefined;
  /**
   * Honesty codes whose full sentence this toolpack instance has already served — every
   * later mention is the bare `⚠ <code>` (the model has the sentence in context).
   */
  explained: Set<HonestyCode>;
  /** `snapshot.subflowResults` as a map — where every mount's OWN log is. */
  subflowResults: Record<string, unknown> | undefined;
  /** The mount whose own log holds an id this log does not (memoised; see `subflowRecords`). */
  homeMountOf: (id: string) => string | undefined;
  /**
   * False in a pack opened by `inspect_tool_run`: the model reaches it only
   * through that tool, which cannot route to `inspect_subflow`, so no hint may
   * name that door there (`WITHOUT_SUBFLOW_DOOR`).
   */
  subflowDoor: boolean;
}

function stagePartOf(runtimeStageId: string): string {
  const hash = runtimeStageId.lastIndexOf('#');
  return hash > 0 ? runtimeStageId.slice(0, hash) : runtimeStageId;
}

function buildIndex(artifacts: TraceToolpackArtifacts): ToolpackIndex {
  const commitLog = artifacts.snapshot.commitLog ?? [];
  const firstIdxOf = new Map<string, number>();
  const lastIdxOf = new Map<string, number>();
  const bundlesOf = new Map<string, CommitBundle[]>();
  const knownPaths = new Set<string>();
  let untrackedStepCount = 0;

  for (let i = 0; i < commitLog.length; i++) {
    const bundle = commitLog[i];
    const id = bundle.runtimeStageId;
    if (!firstIdxOf.has(id)) firstIdxOf.set(id, i);
    lastIdxOf.set(id, i);
    const list = bundlesOf.get(id);
    if (list) list.push(bundle);
    else {
      bundlesOf.set(id, [bundle]);
      if (bundle.untrackedSources && bundle.untrackedSources.length > 0) untrackedStepCount++;
    }
    for (const entry of bundle.trace) knownPaths.add(entry.path);
  }

  const subflowDoor = !WITHOUT_SUBFLOW_DOOR.has(artifacts);
  const subflowResults = subflowDoor ? subflowResultsOf(artifacts.snapshot) : undefined;
  const homes = new Map<string, string | undefined>();

  // Walk the execution tree: node → children → next (≈ execution order).
  const nodes = new Map<string, StageSnapshot>();
  const orderedIds: string[] = [];
  const errorSteps: { id: string; keys: string[] }[] = [];
  const readKeys = new Map<string, string[]>();
  const incompleteReadStages = new Set<string>();
  const indexNode = (node: StageSnapshot, reads?: RecordedStageReads): void => {
    const id = node.runtimeStageId;
    if (id && !nodes.has(id)) {
      nodes.set(id, node);
      orderedIds.push(id);
      const recorded = reads ?? recordedStageReads(node);
      if (recorded?.keys.length) readKeys.set(id, recorded.keys);
      if (recorded?.incomplete) incompleteReadStages.add(id);
      const errorKeys = Object.keys(node.errors ?? {});
      if (errorKeys.length > 0) errorSteps.push({ id, keys: errorKeys });
    }
  };
  const visit = (node: StageSnapshot | undefined): void => {
    if (!node) return;
    indexNode(node);
    for (const child of node.children ?? []) visit(child);
    visit(node.next);
  };
  const tree = artifacts.snapshot.executionTree;
  const list = Array.isArray(tree);
  const rows = list ? stageListRows(tree) : undefined;
  const stageTreeGap =
    list && rows === undefined
      ? '⚠ execution tree is unavailable — stage details and recorded reads cannot be verified.'
      : undefined;
  if (!list) visit(tree);
  else rows?.forEach(({ stage, reads }) => indexNode(stage, reads));

  // Steps present in the commit log but missing from the tree. A subflow's own
  // log opens with its MOUNT's seed commit, which its tree does not hold — so
  // an id that committed before the tree's first step goes FIRST, not last.
  const treeFirstIdx = firstIdxOf.get(orderedIds[0] ?? '') ?? Infinity;
  const before: string[] = [];
  for (const id of bundlesOf.keys()) {
    if (nodes.has(id)) continue;
    if ((firstIdxOf.get(id) ?? Infinity) < treeFirstIdx) before.push(id);
    else orderedIds.push(id);
  }
  orderedIds.unshift(...before);

  const idsByStagePart = new Map<string, string[]>();
  const groupsByStagePart = new Map<string, StageGroup>();
  const groups: StageGroup[] = [];
  for (const id of orderedIds) {
    const stagePart = stagePartOf(id);
    const ids = idsByStagePart.get(stagePart);
    if (ids) ids.push(id);
    else idsByStagePart.set(stagePart, [id]);

    let group = groupsByStagePart.get(stagePart);
    if (!group) {
      group = { stagePart, ids: [], isDecider: false, isSubflow: false, errorIds: [] };
      groupsByStagePart.set(stagePart, group);
      groups.push(group);
    }
    group.ids.push(id);
    const node = nodes.get(id);
    if (node) {
      if (group.name === undefined && node.name !== undefined) group.name = node.name;
      if (group.description === undefined && node.description !== undefined) {
        group.description = node.description;
      }
      if (node.isDecider) group.isDecider = true;
      if (node.subflowId !== undefined) group.isSubflow = true;
      if (Object.keys(node.errors ?? {}).length > 0) group.errorIds.push(id);
    } else {
      const bundle = bundlesOf.get(id)?.[0];
      if (group.name === undefined && bundle) group.name = bundle.stage;
    }
  }

  return {
    commitLog,
    firstIdxOf,
    lastIdxOf,
    bundlesOf,
    nodes,
    orderedIds,
    idsByStagePart,
    knownPaths,
    groups,
    keysReadOf: (id) => readKeys.get(id) ?? [],
    hasReadTracking: readKeys.size > 0,
    incompleteReadStages,
    stageTreeGap,
    errorSteps,
    untrackedStepCount,
    initialState: artifacts.snapshot.initialState as Record<string, unknown> | undefined,
    explained: new Set<HonestyCode>(),
    subflowResults,
    subflowDoor,
    homeMountOf: (id) => {
      if (subflowResults === undefined) return undefined;
      if (!homes.has(id)) homes.set(id, homeMountOf(subflowResults, id));
      return homes.get(id);
    },
  };
}

/**
 * Commit-log anchor for "strictly before this step" lookups. Committed steps
 * anchor at their own first bundle. A step with no commit (defensive — every
 * executed stage normally records at least an empty bundle) anchors at the
 * next committed step in execution order.
 */
function anchorIdxFor(runtimeStageId: string, index: ToolpackIndex): number {
  const own = index.firstIdxOf.get(runtimeStageId);
  if (own !== undefined) return own;
  const position = index.orderedIds.indexOf(runtimeStageId);
  if (position >= 0) {
    for (let i = position + 1; i < index.orderedIds.length; i++) {
      const idx = index.firstIdxOf.get(index.orderedIds[i]);
      if (idx !== undefined) return idx;
    }
  }
  return index.commitLog.length;
}

export { stagePartOf, buildIndex, anchorIdxFor };
export type { ToolpackIndex };
