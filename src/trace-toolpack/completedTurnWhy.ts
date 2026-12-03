import type { TraversedEdge } from 'foottrace/cause';

import {
  type CompletedAgentTurn,
  type CompletedTurnNode,
  readCompletedTurn,
} from '../core/agent/turnEvidence/completedTurnHandle.js';
import { boundTurnEvidence } from '../core/agent/turnEvidence/completedTurnBudget.js';
import { captureOwn } from './causeCapture.js';
import { causeLimits } from './causeLimits.js';
import { projectCauseBasis } from './causeProjection.js';
import { readCauseOfNode } from './causeReader.js';
import { indexCauseStages } from './storedCauseProjection.js';
import { completedChildCauseView } from './subflowRecords.js';

const limits = causeLimits({
  includeBackward: true,
  impact: { maxNodes: 1, maxDepth: 0, maxEdges: 1, maxCalls: 1 },
});

/** Name a bounded set of mounts in the served tree without opening their data. */
function unopenedSubflowGaps(nodes: Iterable<unknown>): string[] {
  const names = new Set<string>();
  let truncated = false;
  for (const node of nodes) {
    const name = captureOwn(node, 'subflowId');
    if (typeof name !== 'string' || name.length === 0 || names.has(name)) continue;
    if (name.length > 128 || names.size === 16) truncated = true;
    else names.add(name);
  }
  if (names.size === 0 && !truncated) return [];
  return [
    'scope-boundary',
    ...[...names].sort().map((name) => `unopened-subflow:${name}`),
    ...(truncated ? ['unopened-subflows-truncated'] : []),
  ];
}

/** Read backward evidence only from the Agent turn held by a host-issued handle. */
export async function explainCompletedTurn(
  owner: object,
  node: CompletedTurnNode,
  handle: CompletedAgentTurn | undefined,
) {
  if (node === undefined) return { gaps: ['turn-unavailable'] };
  const admitted = await readCompletedTurn(owner, handle, node, limits.timeoutMs);
  if (admitted.status !== 'ready') return { gaps: [admitted.status] };
  const { child, nodeId, turn } = admitted;
  if (nodeId === undefined) return { gaps: ['turn-unavailable'] };
  const { snapshot: root, terminal } = turn;
  const runId = terminal.meta.runId;
  const missingChannels = ['unchanged-writes-not-collected', 'skipped-writers-not-collected'];
  const unavailable = (reason: string) =>
    boundTurnEvidence({ runId, facts: [], gaps: [reason, ...missingChannels] });
  const deadline = performance.now() + limits.timeoutMs;
  try {
    const snapshot = child === undefined ? root : completedChildCauseView(root, child);
    if (child !== undefined && snapshot === undefined)
      return { gaps: ['subflow-evidence-unavailable'] };
    const { nodes } = indexCauseStages(captureOwn(snapshot, 'executionTree'));
    missingChannels.push(...unopenedSubflowGaps(nodes.values()));
    const basis = projectCauseBasis(snapshot, nodes);
    if (basis === undefined) return unavailable('cause-not-collected');
    if (basis === 'truncated') return unavailable('cause-truncated');

    const remaining = Math.floor(deadline - performance.now());
    if (remaining < 1) return unavailable('cause-timeout');
    const finding = await readCauseOfNode(basis.graph, nodeId, limits, remaining);
    const backward = finding.backward;
    const facts =
      backward?.edges.map(({ from, to, kind, attribution, evidence }: TraversedEdge) => ({
        from,
        to,
        kind,
        attribution,
        evidence,
      })) ?? [];
    const gaps = new Set((backward?.gaps ?? finding.gaps).map(({ code }) => String(code)));
    if (
      backward === undefined ||
      backward.confidence === 'incomplete' ||
      basis.capture.status !== 'admitted'
    )
      gaps.add('cause-incomplete');
    if (basis.capture.readKeysIncomplete) gaps.add('read-keys-incomplete');
    return boundTurnEvidence({ runId, facts, gaps: [...gaps, ...missingChannels] });
  } catch {
    return unavailable('cause-not-collected');
  }
}
