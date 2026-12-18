/**
 * The film's own labels: the names on the set and the few words on its cards around the run's values. Every value on a
 * card (a tool's name, a message, a count, a standing, a reason) is read from runs.json; only these words are written
 * here. They live beside the scene, so they load with it, late, and not with the page.
 */
import type { LedgerWords } from '../../cinematic';
import { checksOwn } from '../copy';
import type { ModelCall, RecordEntry } from '../types';

export const FILM_WORDS = {
  yourQuestion: 'your question · to the model',
  /* the name that glows across the model on the set; the captions call it the model */
  modelName: 'LLM',
  modelWords: 'model’s words',
  /* the thought cloud holds only thinking the run recorded; none of these runs has any */
  thinking: '…',
  framework: 'the framework',
  frameworkJob: 'carries every message · writes the record',
  call: 'the model’s tool call · to the tool',
  result: 'the tool’s answer · to the model',
  failed: 'the tool failed · to the model',
  absent: 'the tool found nothing · to the model',
  answer: 'the model’s answer · to you',
  held: 'the model’s answer · held back until the checks pass',
  withheld: 'withheld · what reaches you instead',
  sees: (iteration: number) => `What the model sees · call ${iteration}`,
  notEvidence: 'not evidence: the check reads the record, not this request',
  /* stamped on a tag that shows only part of its message */
  shortened: 'shortened',
  /* the note the agentfootprint helper clips to a found-nothing answer, inside the tool */
  noteBy: 'added by the agentfootprint helper, inside the tool',
  /* a found-nothing answer in plain words, from the record's own fields */
  coverage: (lookedFor: string, checked: string, notChecked: string) => [`looked for: ${lookedFor}`, `checked: ${checked} · did not check: ${notChecked}`],
  check: 'The check read only the record',
  checkReads: 'the check reads only the record',
  fields: 'Fields checked',
  ran: 'Checks that could run',
  noneRan: 'No check could run on this record',
  savedRecording: 'read from the saved recording',
} as const;

/** The record's header: its heading, the state of a line, and its counts. */
export const LEDGER_WORDS: LedgerWords = {
  title: 'The record',
  by: 'written only by the framework',
  pending: 'being written',
  written: 'written',
  empty: 'No lines yet: the framework writes the first when your question arrives.',
  lines: (n) => `${n} ${n === 1 ? 'line' : 'lines'}`,
  older: (n) => `${n} more · show all`,
  fewer: 'show newest',
  marks: { pass: 'returned or passed', fail: 'failed', gap: 'a gap the tool declared' },
  tick: (mark) => (mark === 'pass' ? 'checked' : 'check failed'),
  ticked: (mark) => (mark === 'pass' ? 'the check passed this line' : 'the check failed this line'),
};

/**
 * Why the check does not read a line. Its own decisions (`checksOwn`: the Final step's log) are its output, not
 * something it reads; every other unread line is simply not among the keys it reads (`answerFoldReads`).
 */
export const UNREAD = {
  own: { long: 'the check’s own decision', short: 'check’s decision' },
  other: { long: 'not read by the check', short: 'not read' },
} as const;

/** The mark a line carries in the header: none when the check reads it. */
export const unreadMarkOf = (entry: Pick<RecordEntry, 'read' | 'log'>) =>
  entry.read ? undefined : checksOwn(entry) ? UNREAD.own : UNREAD.other;

/** What the model sees on one call, as rows: a name, its value, and whether it is opt-in. */
export function packetRows(call: ModelCall): readonly (readonly [string, string, boolean])[] {
  return [
    ['Instructions', call.instructionsChars ? `${call.instructionsChars} characters` : 'none set by this app', false],
    ['Tools offered', call.tools.join(', '), false],
    ['Conversation so far', `${call.messages.length} ${call.messages.length === 1 ? 'message' : 'messages'}`, false],
    ['Rules and skills turned on', `opt-in · ${call.activated} here`, true],
  ];
}
