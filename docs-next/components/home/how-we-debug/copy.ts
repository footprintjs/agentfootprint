/**
 * The words on /how-we-debug. Every value (the answer, a step, a line, what a read tool gave back) is read from
 * walk.json, which the generator writes from a real run and the read tools' real answers. Only the sentences around
 * those values are written here.
 */
import { BADGE, STEP_WORDS, plainCall, plainValues } from '../clay/words';
import type { BoardRow } from '../clay/record';
import type { DebugChapter } from './timeline';
import type { BoardLine, DebugWalk } from './types';

const ORDINAL = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'] as const;
/** 2 → `second`. */
export const ordinal = (n: number) => ORDINAL[n - 1] ?? `${n}th`;

/** One line of the saved recording as one short sentence anyone can read. Every value in it comes from the line. */
export function plainLine(line: BoardLine): string {
  if (line.key === 'llmLatestContent') return `Model answered: ${line.value}`;
  if (line.from === 'person') return `You asked: ${line.value}`;
  if (line.from === 'model') return `Model asked for: ${plainCall(line.value)}`;
  return `Tool result: ${plainValues(line.value)}`;
}

/** The board's rows. The recording is saved before the film starts, so every line is already there. */
export const rowsOf = (walk: DebugWalk): BoardRow[] =>
  walk.board.map((line) => ({ id: line.id, from: line.from, text: plainLine(line), badge: BADGE[line.from], step: STEP_WORDS[line.stage] ?? line.stage, when: -1 }));

/** What `servedAt` says it cannot prove, in plain words, by the gap's name. The gap's own sentence is in the text below the film. */
export const GAP_PLAIN: Readonly<Record<string, string>> = {
  'cache-transform': 'A cache step after the library could have changed what reached the model.',
  'provider-defaults': 'Settings the app left unset were not recorded, so the model’s own defaults are unknown.',
};

/** A message on the served card, by its role. */
export const ROLE_WORDS: Readonly<Record<string, string>> = {
  user: 'You',
  assistant: 'Model asked for',
  tool: 'Tool result',
  system: 'Instructions',
};

/** The first sentence of the account's "How sure" row: `Not assessed`. */
export const howSureOf = (walk: DebugWalk) => {
  const line = walk.account.rows.find((row) => row.id === 'how-sure')?.lines[0]?.text ?? '';
  return line.split(' — ')[0] ?? line;
};
/** The account's "It found" row, as it reads. */
export const foundOf = (walk: DebugWalk) => walk.account.rows.find((row) => row.id === 'found')?.lines[0]?.text ?? '';

export const LIMITS: readonly string[] = [
  'It reads what the run recorded. What happens inside a tool is not traced, unless the tool keeps its own record.',
  'It shows who wrote a line and what they were given. It does not say whether an answer is true.',
  'Here the model is scripted and the bug is planted, so the walk is short. A real run has more steps; the reads are the same.',
];

export function captions(walk: DebugWalk): Record<DebugChapter, { readonly h: string; readonly s: string }> {
  const { who, saw, tool, find } = walk;
  const last = saw.messages.at(-1);
  return {
    wrong: {
      h: 'A wrong answer reaches you.',
      s: `You asked “${walk.question}”. The agent said “${walk.answer}” That is wrong. The run is over and saved. From here on nothing runs again: each step only reads the saved recording.`,
    },
    who: {
      h: 'Who wrote this answer?',
      s: `Ask the recording. It names the step that last wrote the answer: the model’s ${ordinal(who.callNumber)} call, of ${who.calls}. So the model wrote these words. That says who, not why.`,
    },
    saw: {
      h: 'What did the model see?',
      s: `The recording rebuilds that call’s messages, as the library sent them. The last one is the tool’s result: “${last?.text ?? ''}”. The model repeated what it was given.`,
    },
    born: {
      h: 'Where did that line come from?',
      s: `Follow that one line back. It was born at the step that ran the tool, and the engine wrote it down there, as it happened. It was not pieced together later. The words “${find.query}” were written ${find.matches.length} times in this run, first by that step.`,
    },
    tool: {
      h: 'What did the tool do?',
      s: `The model asked for ${plainValues(tool.proposed)}. The tool’s result named station ${walk.bug.station}. So the record points at the tool, not the model or the prompt. Here the record stops: what happened inside the tool is not traced. In this demo the planted bug is the tool’s station lookup, which sends ${walk.bug.city} to ${walk.bug.station}.`,
    },
    explain: {
      h: 'Explain this answer.',
      s: `The same recording, read back as fixed sentences. “It found: ${foundOf(walk)}” “How sure: ${howSureOf(walk)}.” The library never said the answer was right. It said what it found, and that nothing checked the answer.`,
    },
    more: {
      h: 'When you need more.',
      s: 'Two tools go further; neither is a pure read. One ranks the context behind an answer: it needs an embedder, its scores are a guide, not proof, and its causal mode runs your agent again. The other takes a source out and runs your agent at least twice (three times by default), so with a real model it needs your key. Neither replays the recording.',
    },
    limits: {
      h: 'What it cannot do.',
      s: LIMITS.join(' '),
    },
  };
}

/** The read each stop made, as a quiet label: the call, and whether it only reads. */
export const READ_OF: Readonly<Partial<Record<DebugChapter, keyof Pick<DebugWalk, 'who' | 'saw' | 'born' | 'tool' | 'account'>>>> = {
  who: 'who',
  saw: 'saw',
  born: 'born',
  tool: 'tool',
  explain: 'account',
};

/** The two tools that do more than read, as the code says they work. */
export const MORE: readonly { readonly name: string; readonly plain: string; readonly marks: readonly string[]; readonly href: string }[] = [
  { name: 'localizeContextBug', plain: 'Ranks the context behind an answer', marks: ['beta', 'needs an embedder', 'scores: a guide, not proof', 'causal mode runs your agent again'], href: '/docs/debug/localize-context-bug' },
  { name: 'rerunWithoutSources', plain: 'Takes a source out, runs the agent again', marks: ['beta', 'needs an embedder', 'needs a localizeContextBug report', 'runs your agent 2+ times (3 by default)'], href: '/docs/debug/rerun-without-sources' },
];
