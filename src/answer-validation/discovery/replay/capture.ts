import type { RuntimeSnapshot } from 'footprintjs';
import type { ControlDepRecorder } from 'footprintjs/trace';
import { causalChain, findLastWriter, keysReadFromExecutionTree } from 'foottrace';
import { copyJson } from '../../../lib/boundedJson.js';
import { sha256Hex } from '../../../lib/sha256.js';
import { named } from '../policy/contract.js';
import { captureFacts } from './facts.js';
import { MAX_RECORD, projectRecord } from './record.js';
import type { FindingProofLink, SavedFindingProof } from './types.js';

interface FindingCapture {
  snapshot: RuntimeSnapshot;
  control: ReturnType<ControlDepRecorder['toSnapshot']>;
}

// This scope has one initial lookup and at most one bounded return edge.
const MAX_STEPS = 18;

/** Keep decision IDs and the chosen branch. Never serialize narrative, inputs or filter summaries. */
function choices(control: FindingCapture['control']) {
  const selected = new Map<string, string>();
  for (const { deciderRuntimeStageId: id, evidence } of control.data.decisions) {
    if (!evidence || !('chosen' in evidence) || !named(evidence.chosen) || selected.has(id)) return;
    if (evidence.rules.length !== 1) return;
    for (const rule of evidence.rules) {
      if (
        rule.type !== 'filter' ||
        !rule.conditions.length ||
        rule.matched !== rule.conditions.every((item) => item.result === true) ||
        evidence.chosen !== (rule.matched ? rule.branch : evidence.default) ||
        rule.conditions.some((item) => item.redacted || item.thresholdRedacted)
      )
        return;
    }
    selected.set(id, evidence.chosen);
  }
  return selected;
}

/** Capture the executed route at the final writer. Missing links disable replay only. */
export function captureFindingProof({
  snapshot,
  control,
}: FindingCapture): SavedFindingProof | undefined {
  try {
    const { runId, commitLog, executionTree } = snapshot;
    if (
      !named(runId) ||
      commitLog.length > MAX_STEPS ||
      control.name !== 'control-dependencies' ||
      control.capture?.version !== 1 ||
      control.capture.runId !== runId ||
      control.capture.control !== 'captured'
    )
      return;
    const selected = choices(control);
    const writer = findLastWriter(commitLog, 'answer');
    if (
      !selected ||
      !writer ||
      writer !== commitLog.at(-1) ||
      writer.overwrite.answer !== snapshot.sharedState.answer
    )
      return;
    const tracked = keysReadFromExecutionTree(executionTree);
    const deps = control.data.controlDeps;
    const root = causalChain(commitLog, writer.runtimeStageId, tracked.lookup, {
      controlDeps: (id) => Object.getOwnPropertyDescriptor(deps, id)?.value,
      maxNodes: MAX_STEPS,
      maxDepth: MAX_STEPS,
    });
    if (!root || root.truncated) return;
    const links = new Map<string, FindingProofLink[]>();
    const pending = [root];
    while (pending.length) {
      const step = pending.pop();
      if (!step || links.has(step.runtimeStageId)) continue;
      if (step.incompleteSources?.length || links.size >= MAX_STEPS) return;
      const parents: FindingProofLink[] = [];
      for (const { parent, kind, key } of step.parentEdges) {
        pending.push(parent);
        parents.push({
          step: parent.runtimeStageId,
          kind,
          ...(kind === 'data' && key ? { via: key } : {}),
        });
      }
      links.set(step.runtimeStageId, parents);
    }
    if (links.size !== commitLog.length) return;
    const facts = captureFacts();
    const rows = commitLog.map((commit, index) => {
      const { idx, stageId: stage, runtimeStageId: id, overwrite, redactedPaths } = commit;
      if (idx !== index || redactedPaths.length || !links.has(id)) throw Error('Incomplete step');
      const decision = selected.get(id);
      selected.delete(id);
      return {
        id,
        commitIdx: idx,
        stage,
        parents: links.get(id),
        ...facts(stage, overwrite, decision),
      };
    });
    if (selected.size) return;
    const packet = copyJson({ version: 1, runId, rows }, MAX_RECORD, true, 8);
    const proof = projectRecord(packet);
    if (!proof) return;
    const record = JSON.stringify(packet);
    return { record, pin: Object.freeze({ ...proof.identity, sha256: sha256Hex(record) }) };
  } catch {
    return undefined;
  }
}
