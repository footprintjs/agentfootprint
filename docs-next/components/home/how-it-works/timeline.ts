/** When things happen in the How it works film, in beats. Small on purpose: the page imports it up front. */

export type HowChapter = 'stage' | 'ask' | 'tool' | 'back' | 'answer' | 'check' | 'account' | 'limits';

export const HOW_CHAPTERS: readonly HowChapter[] = ['stage', 'ask', 'tool', 'back', 'answer', 'check', 'account', 'limits'];

/** The opening is long enough for the question to be typed on the laptop under the title. */
export const T = {
  stageA: 1.6,
  askA: 3.6,
  toolA: 5.8,
  backA: 7.8,
  answerA: 9.8,
  checkA: 11.6,
  acctA: 14.0,
  limA: 15.8,
  end: 17.6,
} as const;

const START: Record<HowChapter, number> = {
  stage: T.stageA,
  ask: T.askA,
  tool: T.toolA,
  back: T.backA,
  answer: T.answerA,
  check: T.checkA,
  account: T.acctA,
  limits: T.limA,
};

export const startOf = (chapter: HowChapter) => START[chapter];

/** Which caption is on screen when. `hero` is the opening H1. */
export const CHAPTERS: readonly (readonly [HowChapter | 'hero', number, number])[] = [
  ['hero', 0, T.stageA - 0.05],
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
  { label: '1', name: 'The stage is set', at: T.stageA + 0.1, letter: true },
  { label: '2', name: 'Your question goes to the model', at: T.askA + 0.1, letter: true },
  { label: '3', name: 'The model asks for a tool', at: T.toolA + 0.1, letter: true },
  { label: '4', name: 'The tool’s answer comes back', at: T.backA + 0.1, letter: true },
  { label: '5', name: 'The model answers', at: T.answerA + 0.1, letter: true },
  { label: '6', name: 'The check', at: T.checkA + 0.1, letter: true },
  { label: '7', name: 'Explain this answer', at: T.acctA + 0.1, letter: true },
  { label: '8', name: 'What it cannot do', at: T.limA + 0.1, letter: true },
];
