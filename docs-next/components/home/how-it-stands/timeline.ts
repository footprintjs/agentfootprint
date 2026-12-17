/** When things happen in the How it stands film, in beats. Small on purpose: the page imports it up front. */

export type StandChapter = 'shape' | 'rule' | 'person' | 'result' | 'answer' | 'standing' | 'ledger' | 'limits';

export const STAND_CHAPTERS: readonly StandChapter[] = ['shape', 'rule', 'person', 'result', 'answer', 'standing', 'ledger', 'limits'];

export const T = {
  shapeA: 0.9,
  ruleA: 2.8,
  personA: 4.5,
  resultA: 6.2,
  answerA: 7.9,
  standA: 9.8,
  ledgerA: 11.6,
  limA: 13.3,
  end: 15.1,
} as const;

const START: Record<StandChapter, number> = {
  shape: T.shapeA,
  rule: T.ruleA,
  person: T.personA,
  result: T.resultA,
  answer: T.answerA,
  standing: T.standA,
  ledger: T.ledgerA,
  limits: T.limA,
};

export const startOf = (chapter: StandChapter) => START[chapter];

/** Which caption is on screen when. `hero` is the opening H1. */
export const CHAPTERS: readonly (readonly [StandChapter | 'hero', number, number])[] = [
  ['hero', 0, 0.85],
  ...STAND_CHAPTERS.map((id, i) => {
    const next = STAND_CHAPTERS[i + 1];
    return [id, START[id], next ? START[next] - 0.05 : 1e9] as const;
  }),
];

/** The frame each chapter holds on when motion is reduced: its last moment. */
export const STILLS: Readonly<Record<StandChapter, number>> = Object.fromEntries(
  STAND_CHAPTERS.map((id, i) => {
    const next = STAND_CHAPTERS[i + 1];
    return [id, next ? START[next] - 0.35 : T.end];
  }),
) as Record<StandChapter, number>;

/** The scrubber's stops: a number on the rail, a name for screen readers. */
export const RAIL: readonly { readonly label: string; readonly name: string; readonly at: number; readonly letter: boolean }[] = [
  { label: '1', name: 'Calling a tool: the argument check', at: T.shapeA + 0.1, letter: true },
  { label: '2', name: 'Calling a tool: a permission rule', at: T.ruleA + 0.1, letter: true },
  { label: '3', name: 'Calling a tool: a person checks in', at: T.personA + 0.1, letter: true },
  { label: '4', name: 'Reading a result', at: T.resultA + 0.1, letter: true },
  { label: '5', name: 'Giving the answer', at: T.answerA + 0.1, letter: true },
  { label: '6', name: 'The standing', at: T.standA + 0.1, letter: true },
  { label: '7', name: 'No check ran is a state', at: T.ledgerA + 0.1, letter: true },
  { label: '8', name: 'What it cannot show', at: T.limA + 0.1, letter: true },
];
