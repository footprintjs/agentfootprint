import type { AnswerAssessment } from '../types.js';

type Verdict = Pick<AnswerAssessment, 'assessment' | 'standing'>;
type Outcome = Verdict['standing'];
export interface Facts {
  readonly withheld: boolean;
  readonly hasReason: boolean;
  readonly needsInput: boolean;
  readonly supported: boolean;
  readonly ran: boolean;
}

const outcomes = {
  'not-assessed': 'not-applicable',
  ask: 'unknown',
  'not-sure': 'unknown',
  known: 'known',
  consistent: 'unrefuted',
} as const satisfies Record<Outcome, Verdict['assessment']>;

// Every edge points to a leaf or a later decision. The predicates are lazy:
// a withheld record cannot authorize a reason, support or check read.
type Edge = Outcome | keyof Facts;
const chart = {
  withheld: ['not-assessed', 'hasReason'],
  hasReason: ['needsInput', 'supported'],
  needsInput: ['ask', 'not-sure'],
  supported: ['known', 'ran'],
  ran: ['consistent', 'not-assessed'],
} as const satisfies Record<keyof Facts, readonly [Edge, Edge]>;

export type Visit = { readonly question: keyof Facts; readonly yes: boolean; readonly next: Edge };

/** One synchronous decision for the live stage and every saved reader. */
export function decide(facts: Facts, path?: Visit[]): Verdict {
  let edge: Edge = 'withheld';
  while (isQuestion(edge)) {
    const yes: boolean = facts[edge];
    const next: Edge = chart[edge][yes ? 0 : 1];
    path?.push({ question: edge, yes, next });
    edge = next;
  }
  return { assessment: outcomes[edge], standing: edge };
}

function isQuestion(edge: Edge): edge is keyof Facts {
  return Object.hasOwn(chart, edge);
}
