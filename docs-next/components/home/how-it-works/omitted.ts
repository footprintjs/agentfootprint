/**
 * What the record holds that the header does not show, in plain words: the footnote under the record. Built from each
 * run's own lists in runs.json (`unshown`: every other key the record writes; `flags`: the values the check also reads),
 * never typed per run. `omitted.test.ts` fails when a run writes a key no group below names, so a new key cannot slip
 * past the footnote.
 */
import type { HowRun } from './types';

/** Every key the runs write but the header does not show, in groups a reader can follow. */
export const OMITTED: readonly (readonly [words: string, keys: readonly string[]])[] = [
  [
    'what each call was sent',
    [
      'userMessage',
      'newMessages',
      'systemPromptInjections',
      'messagesInjections',
      'toolsInjections',
      'activeInjections',
      'activatedInjectionIds',
      'activeByslot',
      'dynamicToolSchemas',
      'skillHistory',
      'deliveredMessageKeys',
    ],
  ],
  [
    'token counts and cost',
    ['totalInputTokens', 'totalOutputTokens', 'cumTokensInput', 'cumTokensOutput', 'cumEstimatedUsd', 'costBudgetHit', 'contextTokensRemaining', 'receipt'],
  ],
  ['start times', ['turnStartMs', 'pausedToolStartMs']],
  ['cache marks', ['cacheMarkers', 'cachingDisabled']],
  ['ids', ['runIdentity', 'runIdentitySource', 'runSessionId', 'toolResourceOwner', 'sourceLinkConsumer', 'sourceLinkServedRows']],
  ['loop counters', ['iteration', 'maxIterations']],
  ['the model’s thinking', ['thinkingBlocks']],
  ['working copies', ['lastToolResult', 'toolResults', 'toolCallLedger', 'pausedToolName', 'finalContent']],
  [
    'the answer layer’s notes',
    ['answerGuarantee', 'honestyLayers', 'outputAttempts', 'answerValidationCommitted', 'answerValidationBlocked', 'answerAssessment', 'answerStandingLine'],
  ],
];

/** The values the check also reads that are not lines on the header, in plain words. */
export const FLAG_WORDS: Readonly<Record<string, string>> = {
  turnNumber: 'the turn number',
  pausedToolCallId: 'a pause marker',
  enteredToolCallsComplete: 'a “started calls complete” mark',
  settledToolCallsComplete: 'a “finished calls complete” mark',
};

const list = (items: readonly string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

/** The groups of `OMITTED` this run writes a key of, in the table's order. */
export const omittedOf = (run: HowRun) => OMITTED.filter(([, keys]) => keys.some((key) => run.unshown.includes(key))).map(([words]) => words);

/** What the record holds that its lines do not show, as one sentence ('' when nothing is left out). */
export function heldNote(run: HowRun): string {
  const held = omittedOf(run);
  return held.length ? `The record holds more than these lines: ${list(held)}.` : '';
}

/** The footnote under the record: what it holds that the header does not show, and what else the check reads. */
export function recordNote(run: HowRun): string {
  const read = run.flags.map(([key]) => FLAG_WORDS[key] ?? key);
  const also = read.length ? ` The check also reads ${list(read)}.` : '';
  return `${heldNote(run)}${also}`.trim();
}
