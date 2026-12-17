/**
 * The film's own labels: the names on the set and the few words on its cards around the run's values. Every value on a
 * card (a tool's name, a message, a count, a standing, a reason) is read from runs.json; only these words are written
 * here. They live beside the scene, so they load with it, late, and not with the page.
 */
import { REASON_PLAIN } from '../copy';
import type { HowRun, ModelCall } from '../types';

export const FILM_WORDS = {
  yourQuestion: 'your question',
  model: 'the model',
  modelWords: 'model’s words',
  /* the thought cloud holds only thinking the run recorded; none of these runs has any */
  thinking: '…',
  framework: 'the framework',
  frameworkJob: 'carries every message · writes the record',
  call: 'the model’s tool call',
  result: 'the tool’s answer',
  failed: 'the tool failed',
  absent: 'the tool found nothing',
  answer: 'the model’s answer',
  held: 'the model’s answer · held back until the checks pass',
  withheld: 'withheld · what reaches you instead',
  sees: (iteration: number) => `What the model sees · call ${iteration}`,
  notEvidence: 'Not evidence: none of this is written on the record',
  check: 'The check read only the record',
  checkReads: 'the check reads only the glass',
  plan: 'Your app’s plan',
  noPlan: 'No plan in this run',
  noPlanWhy: 'This app named no fields to check.',
  appOwn: 'Your app’s own check',
  appWrote: 'written by your app',
  ran: 'Checks that could run',
  noneRan: 'No check could run on this record',
  savedRecording: 'read from the saved recording',
} as const;

/** What the model sees on one call, as rows: a name, its value, and whether it is opt-in. The tools' row is the third. */
export function packetRows(call: ModelCall): readonly (readonly [string, string, boolean])[] {
  return [
    ['Instructions', call.instructionsChars ? `${call.instructionsChars} characters` : 'none set by this app', false],
    ['Rules and skills turned on', `opt-in · ${call.activated} here`, true],
    ['Tools offered', call.tools.join(', '), false],
    ['Conversation so far', `${call.messages.length} ${call.messages.length === 1 ? 'message' : 'messages'}`, false],
  ];
}

/** A plan's items, each with what it checks and its decision: the fields, then your app's own check. */
export function planItems(run: HowRun) {
  const plan = run.plan;
  if (!plan) return [];
  const checks = run.entries.filter((e) => e.key === 'answerValidation' && e.id !== 'answerValidation');
  const stepFor = (checkId: string) => run.entries.find((e) => e.log === 'final' && e.points === checkId)?.id;
  const appName = plan.appCheck.split(':').slice(0, -1).join(':');
  const appDecision = plan.appCheck.split(': ').pop() ?? '';
  return [
    ...plan.fields.map((f) => {
      const check = checks.find((e) => e.fields.some(([k, v]) => k === 'id' && v === `${f.key}:${f.algorithm}`));
      return { name: f.key, what: `a ${f.kind} check`, code: f.algorithm, pass: f.decision === 'checked-pass', reason: REASON_PLAIN[f.reason] ?? f.reason, line: (check && stepFor(check.id)) ?? check?.id ?? '' };
    }),
    { name: FILM_WORDS.appOwn, what: FILM_WORDS.appWrote, code: appName, pass: appDecision === 'checked-pass', reason: '', line: checks.find((e) => e.from === 'app')?.id ?? '' },
  ];
}
