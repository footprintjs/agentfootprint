import { flowChart } from 'footprintjs';
import type { FindingDraft, InvestigationTrace } from '../types.js';
import { declaration } from './declaration/flowchart.js';
import { observation } from './observation/flowchart.js';
import { verdict } from './verdict/flowchart.js';

/** One private chart per admitted draft. No raw prompts, evidence values or dispatch handles. */
export function buildReview(
  claim: FindingDraft['claim'],
  evidence: InvestigationTrace['evidence'],
  remaining: number,
) {
  return flowChart(
    'Finding review',
    (s) => {
      s.$setValue('remaining', remaining);
    },
    'honesty',
  )
    .addSubFlowChartNext('declaration', declaration(claim), 'Declaration', {
      inputMapper: () => ({}),
      outputMapper: (value) => ({ declaration: value }),
    })
    .addSubFlowChartNext('observation', observation(evidence), 'Observation', {
      inputMapper: () => ({}),
      outputMapper: (value) => ({ observation: value }),
    })
    .addSubFlowChartNext('verdict', verdict(), 'Verdict', {
      inputMapper: ({ declaration, observation, remaining }) => ({
        declaration,
        observation,
        remaining,
      }),
      outputMapper: (result) => ({ route: result?.route, note: result?.note }),
    })
    .build();
}
