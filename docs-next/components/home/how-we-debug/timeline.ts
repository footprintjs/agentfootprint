/** When things happen in the How we debug film, in beats. Small on purpose: the page imports it up front. */

export type DebugChapter = 'wrong' | 'who' | 'saw' | 'born' | 'tool' | 'explain' | 'more' | 'limits';

export const DEBUG_CHAPTERS: readonly DebugChapter[] = ['wrong', 'who', 'saw', 'born', 'tool', 'explain', 'more', 'limits'];

export const T = {
  wrongA: 0.9,
  whoA: 2.6,
  sawA: 4.3,
  bornA: 6.0,
  toolA: 7.8,
  explainA: 9.6,
  moreA: 11.3,
  limA: 13.0,
  end: 14.8,
} as const;

const START: Record<DebugChapter, number> = {
  wrong: T.wrongA,
  who: T.whoA,
  saw: T.sawA,
  born: T.bornA,
  tool: T.toolA,
  explain: T.explainA,
  more: T.moreA,
  limits: T.limA,
};

export const startOf = (chapter: DebugChapter) => START[chapter];

/** Which caption is on screen when. `hero` is the opening H1. */
export const CHAPTERS: readonly (readonly [DebugChapter | 'hero', number, number])[] = [
  ['hero', 0, 0.85],
  ...DEBUG_CHAPTERS.map((id, i) => {
    const next = DEBUG_CHAPTERS[i + 1];
    return [id, START[id], next ? START[next] - 0.05 : 1e9] as const;
  }),
];

/** The frame each chapter holds on when motion is reduced: its last moment. */
export const STILLS: Readonly<Record<DebugChapter, number>> = Object.fromEntries(
  DEBUG_CHAPTERS.map((id, i) => {
    const next = DEBUG_CHAPTERS[i + 1];
    return [id, next ? START[next] - 0.35 : T.end];
  }),
) as Record<DebugChapter, number>;

/** The scrubber's stops: a number on the rail, a name for screen readers. */
export const RAIL: readonly { readonly label: string; readonly name: string; readonly at: number; readonly letter: boolean }[] = [
  { label: '1', name: 'The wrong answer', at: T.wrongA + 0.1, letter: true },
  { label: '2', name: 'Who wrote this answer', at: T.whoA + 0.1, letter: true },
  { label: '3', name: 'What the model saw', at: T.sawA + 0.1, letter: true },
  { label: '4', name: 'Where that line came from', at: T.bornA + 0.1, letter: true },
  { label: '5', name: 'What the tool did', at: T.toolA + 0.1, letter: true },
  { label: '6', name: 'Explain this answer', at: T.explainA + 0.1, letter: true },
  { label: '7', name: 'When you need more', at: T.moreA + 0.1, letter: true },
  { label: '8', name: 'What it cannot do', at: T.limA + 0.1, letter: true },
];
