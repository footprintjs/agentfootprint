import type { CauseResult, Gap } from 'foottrace/cause';
import type { TraceCauseArtifacts } from '../causeTypes.js';

// Only the producer's backward-only index has this shape. A supplied graph,
// stored attestation or snapshot must keep its own assessment intact.
const indexed = new WeakSet<TraceCauseArtifacts>();

export function indexedArtifacts(graph: TraceCauseArtifacts['graph']): TraceCauseArtifacts {
  const cause = Object.freeze({ graph });
  indexed.add(cause);
  return cause;
}

const limits = new Set([
  'not-collected',
  'untracked-input',
  'node-limit',
  'depth-limit',
  'edge-limit',
  'call-limit',
]);

/** Fit complete recorded edges, with their original evidence, into one
 * already limited response. Never replay or widen a query to get more data. */
export function indexedPrefix(
  cause: TraceCauseArtifacts,
  finding: CauseResult,
  maxChars: number,
): string | undefined {
  const { backward, impact, nodeId } = finding;
  if (
    !indexed.has(cause) ||
    !backward ||
    backward.confidence !== 'incomplete' ||
    finding.rootCause !== undefined ||
    finding.path.length ||
    finding.alternatives.length ||
    finding.withheldRoots ||
    finding.attention.length ||
    impact.nodes.length ||
    impact.edges.length ||
    finding.gaps.some((gap) => !limits.has(gap.code))
  )
    return;

  // A missing edge cannot be interpreted as a missing dependency. Keep
  // backward and impact limits distinct. Never reassign a gap to a new node.
  const gaps: Gap[] = [...new Set(backward.gaps.map((gap) => gap.code))].map((code) => ({
    code,
    evidence: [],
  }));
  gaps.push({ code: 'truncated', evidence: [] });
  const all = [...gaps, ...impact.gaps.filter((gap) => !gaps.some((g) => g.code === gap.code))];
  const total = backward.edges.length;
  let low = 1,
    high = total;
  let best: string | undefined;
  while (low <= high) {
    const count = Math.floor((low + high) / 2);
    const edges = backward.edges.slice(0, count);
    const nodes = [...new Set([nodeId, ...edges.flatMap((edge) => [edge.from, edge.to])])];
    const text = JSON.stringify({
      tool: 'root_cause',
      mode: 'recorded-evidence',
      finding: { ...finding, backward: { ...backward, nodes, edges, gaps }, gaps: all },
      interpretation: `Showing ${count} of ${total} recorded backward links within the output limit. Backward gaps are grouped by type. No root cause is established.`,
    });
    if (text.length <= maxChars) {
      best = text;
      low = count + 1;
    } else high = count - 1;
  }
  return best;
}
