import type { CommitBundle, LogAddress } from 'foottrace';
import { STAGE_IDS, SUBFLOW_IDS } from '../../../../../../lib/conventions.js';
import { readLogAddress } from '../../../../../../recorders/observability/recordingParts/invocations.js';
import {
  sameCompletedLog,
  type CompletedTurnChild,
} from '../../../../turnEvidence/completedTurnScope.js';
import type { CompletedTurnNode } from '../../../../turnEvidence/completedTurnHandle.js';
import { isRecord, type RecordedTurn } from '../../../../turnEvidence/source.js';
import { MAX_EXECUTION_CLAIM_PROSE_CHARS } from '../check/bounds.js';
import { lastWriteIndex, readCommits, setValue, writesKey } from './commits.js';

export const ASSESSMENT_KEY = 'answerExecutionClaims';

export interface CommitAddress {
  readonly logAddress: LogAddress;
  readonly runtimeStageId: string;
  readonly commitIndex: number;
}

export interface DeliveredBinding {
  readonly text: string;
  readonly report: unknown;
  readonly log: readonly CommitBundle[];
  readonly engineRunId: string;
  readonly route: CommitAddress;
  readonly final: CommitAddress;
}

export function finalNode(turn: RecordedTurn): CompletedTurnNode | undefined {
  const { meta, payload } = turn.terminal;
  const position = meta.sourcePosition;
  const logAddress = readLogAddress(position);
  if (
    turn.resumed ||
    meta.rootTurn !== true ||
    payload.replyAuthor !== undefined ||
    payload.refused !== undefined ||
    payload.stoppedEarly !== undefined ||
    position?.engineRunId !== turn.snapshot?.runId ||
    logAddress?.drillPath.length !== 1 ||
    meta.subflowPath?.length !== 1 ||
    meta.subflowPath[0] !== SUBFLOW_IDS.FINAL ||
    typeof meta.runtimeStageId !== 'string'
  )
    return undefined;
  return { id: meta.runtimeStageId, runId: meta.runId, logAddress };
}

/** The native Final input and both delivery commits must agree with the assessed bytes. */
export function deliveredBinding(
  turn: RecordedTurn,
  child: CompletedTurnChild,
): DeliveredBinding | undefined {
  const node = finalNode(turn);
  const root = readLogAddress(turn.snapshot?.logAddress);
  const position = turn.terminal.meta.sourcePosition;
  const text = turn.terminal.payload.finalContent;
  if (
    node === undefined ||
    position === undefined ||
    root?.drillPath.length !== 0 ||
    root.logRunId !== node.logAddress.logRunId ||
    !sameCompletedLog(child.address, node.logAddress) ||
    child.result.subflowId !== SUBFLOW_IDS.FINAL ||
    child.mount !== node.logAddress.drillPath[0] ||
    typeof text !== 'string' ||
    text.length > MAX_EXECUTION_CLAIM_PROSE_CHARS ||
    !Number.isSafeInteger(position.committedThroughIdx) ||
    position.committedThroughIdx < 0
  )
    return undefined;

  const tree = child.result.treeContext;
  const inner = isRecord(tree) ? readCommits(tree.history) : undefined;
  const finalIndex = position.committedThroughIdx + 1;
  const final = inner?.[finalIndex];
  const seed = inner?.[0];
  if (
    final?.runtimeStageId !== node.id ||
    final.stageId !== `${SUBFLOW_IDS.FINAL}/${STAGE_IDS.PREPARE_FINAL}` ||
    seed?.runtimeStageId !== child.mount ||
    seed.stageId !== SUBFLOW_IDS.FINAL ||
    setValue(seed, 'llmLatestContent') !== text ||
    setValue(final, 'finalContent') !== text ||
    inner?.slice(1, finalIndex).some((commit) => writesKey(commit, 'llmLatestContent'))
  )
    return undefined;

  const log = readCommits(turn.snapshot?.commitLog);
  if (log === undefined) return undefined;
  // The Route write leads directly to the exact branch mount. The mount's
  // root commit may carry undefined; Final's own commit proves delivered bytes.
  const assessmentIndex = log.findIndex((commit) => writesKey(commit, ASSESSMENT_KEY));
  const route = log[assessmentIndex];
  const mount = log[assessmentIndex + 1];
  if (
    route?.stageId !== SUBFLOW_IDS.ROUTE ||
    mount?.stageId !== SUBFLOW_IDS.FINAL ||
    mount.runtimeStageId !== child.mount ||
    !writesKey(mount, 'finalContent') ||
    log.slice(assessmentIndex + 1).some((commit) => writesKey(commit, ASSESSMENT_KEY))
  )
    return undefined;

  const assessed = log[lastWriteIndex(log, assessmentIndex, 'llmLatestContent')];
  if (setValue(assessed, 'llmLatestContent') !== text) return undefined;
  return {
    text,
    report: setValue(route, ASSESSMENT_KEY),
    log,
    engineRunId: position.engineRunId,
    route: { logAddress: root, runtimeStageId: route.runtimeStageId, commitIndex: assessmentIndex },
    final: { logAddress: node.logAddress, runtimeStageId: node.id, commitIndex: finalIndex },
  };
}
