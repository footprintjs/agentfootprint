import { FlowChartExecutor } from 'footprintjs';
import type { FindingDraft, FindingReviewAttempt, InvestigationTrace } from '../types.js';
import { type Outcome, revisit, withheld } from './verdict/compare.js';
import { buildReview } from './flowchart.js';
import type { FindingField } from '../../types.js';

// These are stage IDs recorded by the child executor. A route alone never
// establishes that the corresponding branch ran.
const stages = {
  'verdict/accept': ['accept', 'supported'],
  'verdict/gap': ['gap', 'unresolved'],
  'verdict/repair': ['repair', 'revise'],
  'verdict/block': ['block', 'withheld'],
} as const;

function entry(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export async function reviewChart(
  draft: FindingDraft,
  trace: InvestigationTrace,
  remaining: number,
  reason: FindingField['reason'],
  record?: (attempt: FindingReviewAttempt) => void,
): Promise<Outcome> {
  const chart = buildReview(draft.claim, trace.evidence, remaining);
  const run = new FlowChartExecutor(chart);
  run.setReadTracking('full');
  await run.run();
  const snapshot = run.getSnapshot();
  const { route, note, declaration, observation } = snapshot.sharedState;
  const log = run.getSubflowResults().get('verdict')?.treeContext.history;
  const last = entry(log?.at(-1));
  const id = last?.stageId;
  if (
    entry(log?.at(-2))?.stageId !== 'verdict/review' ||
    typeof id !== 'string' ||
    !Object.hasOwn(stages, id)
  )
    return withheld();
  const [branch, expected] = stages[id as keyof typeof stages];
  if (
    route !== expected ||
    entry(last?.overwrite)?.route !== route ||
    declaration !== draft.claim ||
    observation !== trace.evidence
  )
    return withheld();
  if (
    note !== 'match-recorded' &&
    note !== 'complete-negative' &&
    note !== 'incomplete-coverage' &&
    note !== 'unavailable'
  )
    return withheld();
  record?.(
    Object.freeze({ claim: draft.claim, evidence: trace.evidence, branch, route: expected }),
  );
  if (expected === 'withheld') return withheld();
  return {
    route: expected,
    investigation: trace,
    ...(expected === 'revise' ? { note, revisit: revisit(reason) } : {}),
  };
}
