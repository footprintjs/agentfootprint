import { FlowChartExecutor } from 'footprintjs';
import type { FindingDraft, InvestigationTrace } from '../types.js';
import { type Outcome, withheld, revisit } from './verdict/compare.js';
import { buildReview } from './flowchart.js';
import type { FindingField } from '../../types.js';

export async function reviewChart(
  draft: FindingDraft,
  trace: InvestigationTrace,
  remaining: number,
  reason: FindingField['reason'],
): Promise<Outcome> {
  const chart = buildReview(draft.claim, trace.evidence, remaining);
  const run = new FlowChartExecutor(chart);
  run.setReadTracking('full');
  await run.run();
  const { route, note } = run.getSnapshot().sharedState;
  if (note !== 'match-recorded' && note !== 'complete-negative' && note !== 'incomplete-coverage')
    return withheld();
  if (route !== 'supported' && route !== 'revise' && route !== 'unresolved') return withheld();
  return {
    route,
    investigation: trace,
    ...(route === 'revise' ? { note, revisit: revisit(reason) } : {}),
  };
}
