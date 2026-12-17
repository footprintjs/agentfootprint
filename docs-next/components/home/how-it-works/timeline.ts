/** When things happen in the How it works film, in beats. Small on purpose: the page imports it up front. */

export type HowChapter =
  | 'ask'
  | 'context'
  | 'model'
  | 'tool'
  | 'answer'
  | 'plan'
  | 'check'
  | 'account'
  | 'limits';

export const HOW_CHAPTERS: readonly HowChapter[] = [
  'ask',
  'context',
  'model',
  'tool',
  'answer',
  'plan',
  'check',
  'account',
  'limits',
];

/** The opening is long enough for the question to be typed on the laptop under the title. */
export const T = {
  askA: 1.6,
  ctxA: 3.5,
  modelA: 5.0,
  toolA: 6.5,
  answerA: 8.9,
  planA: 10.5,
  checkA: 12.5,
  acctA: 14.7,
  limA: 16.5,
  end: 18.3,
} as const;

const START: Record<HowChapter, number> = {
  ask: T.askA,
  context: T.ctxA,
  model: T.modelA,
  tool: T.toolA,
  answer: T.answerA,
  plan: T.planA,
  check: T.checkA,
  account: T.acctA,
  limits: T.limA,
};

export const startOf = (chapter: HowChapter) => START[chapter];

/** Which caption is on screen when. `hero` is the opening H1. */
export const CHAPTERS: readonly (readonly [HowChapter | 'hero', number, number])[] = [
  ['hero', 0, T.askA - 0.05],
  ...HOW_CHAPTERS.map((id, i) => {
    const next = HOW_CHAPTERS[i + 1];
    return [id, START[id], next ? START[next] - 0.05 : 1e9] as const;
  }),
];

/** The frame each chapter holds on when motion is reduced: its last moment. */
export const STILLS: Readonly<Record<HowChapter, number>> = Object.fromEntries(
  HOW_CHAPTERS.map((id, i) => {
    const next = HOW_CHAPTERS[i + 1];
    return [id, next ? START[next] - 0.35 : T.end];
  }),
) as Record<HowChapter, number>;

/** The scrubber's stops: a number on the rail, a name for screen readers. */
export const RAIL: readonly { readonly label: string; readonly name: string; readonly at: number; readonly letter: boolean }[] = [
  { label: '1', name: 'You ask', at: T.askA + 0.1, letter: true },
  { label: '2', name: 'What the model sees', at: T.ctxA + 0.1, letter: true },
  { label: '3', name: 'The model asks for a tool', at: T.modelA + 0.1, letter: true },
  { label: '4', name: 'The tool runs', at: T.toolA + 0.1, letter: true },
  { label: '5', name: 'The model answers', at: T.answerA + 0.1, letter: true },
  { label: '6', name: 'What your app said to check', at: T.planA + 0.1, letter: true },
  { label: '7', name: 'The check', at: T.checkA + 0.1, letter: true },
  { label: '8', name: 'Explain this answer', at: T.acctA + 0.1, letter: true },
  { label: '9', name: 'What it cannot do', at: T.limA + 0.1, letter: true },
];
