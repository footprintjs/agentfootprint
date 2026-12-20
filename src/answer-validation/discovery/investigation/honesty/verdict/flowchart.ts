import { flowChart, decide } from 'footprintjs';
import type { FindingDraft, InvestigationTrace } from '../../types.js';
import { compare, type Outcome } from './compare.js';
interface State {
  [key: string]: unknown;
  declaration: FindingDraft['claim'];
  observation: InvestigationTrace['evidence'];
  remaining: number;
  agrees: boolean;
  settled: boolean;
  note: Outcome['note'];
  route: Outcome['route'];
}

export function verdict() {
  return flowChart<State>(
    'Compare declaration and observation',
    (s) => {
      const comparison = compare(s.observation, s.declaration);
      s.agrees = comparison.agrees;
      s.settled = comparison.settled;
      s.note = comparison.note;
    },
    'compare',
  )
    .addDeciderFunction(
      'Does this draft need revision?',
      (s) =>
        decide(
          s,
          [
            {
              when: { agrees: { eq: true }, settled: { eq: true } },
              then: 'accept',
              label: 'Claim agrees with a settled finding',
            },
            {
              when: { agrees: { eq: true }, settled: { eq: false } },
              then: 'gap',
              label: 'Uncertainty remains visible',
            },
            {
              when: { agrees: { eq: false }, remaining: { gt: 0 } },
              then: 'repair',
              label: 'Reuse the same evidence once',
            },
          ],
          { branch: 'block', label: 'No draft budget remains' },
        ),
      'review',
    )
    .addFunctionBranch('accept', 'Keep the scoped claim', (s) => {
      s.route = 'supported';
      return { route: s.route, note: s.note };
    })
    .addFunctionBranch('gap', 'Preserve uncertainty', (s) => {
      s.route = 'unresolved';
      return { route: s.route, note: s.note };
    })
    .addFunctionBranch('repair', 'Return to the draft', (s) => {
      s.route = 'revise';
      return { route: s.route, note: s.note };
    })
    .addFunctionBranch('block', 'Withhold the disputed claim', (s) => {
      s.route = 'withheld';
      return { route: s.route, note: s.note };
    })
    .setDefault('block')
    .end()
    .build();
}
