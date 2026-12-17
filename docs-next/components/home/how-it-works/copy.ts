/**
 * The words on /how-it-works. Every value about a run (a tool result, a standing,
 * a reason, an entry name) is read from runs.json, which the generator writes
 * from real runs. Only the sentences around those values are written here.
 */
import type { HowChapter } from './timeline';
import type { EntryFrom, HowRun, RunId } from './types';

export const RUN_LABEL: Record<RunId, string> = {
  a: 'Tool returned',
  b: 'Tool failed',
  c: 'Tool left a gap',
  d: 'Fields match',
  e: 'Fields differ',
};

/** How each standing value reads on the page. `not-assessed` is "not checked": neither a pass nor a failure. */
export const STANDING_WORDS: Record<string, string> = {
  known: 'Known',
  consistent: 'Consistent',
  'not-sure': 'Not sure',
  ask: 'Ask',
  'not-assessed': 'Not checked',
};

export const FROM_WORDS: Record<EntryFrom, string> = {
  person: 'a person',
  model: 'model’s words',
  tool: 'the tool',
  'tool-declaration': 'tool’s declaration',
  framework: 'framework saw it',
  app: 'your app',
  verifier: 'field algorithm',
};

export const LIMITS: readonly string[] = [
  'It trusts what a tool declares about what it checked.',
  'It catches claims the record does not support, not claims that are false.',
  '“Known” is only as good as your app’s own check.',
  'Without a passed check from your app, the best an answer can reach is “consistent”, never “known”.',
];

const list = (items: readonly string[]) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

const field = (run: HowRun, id: string, key: string) =>
  run.entries.find((entry) => entry.id === id)?.fields.find(([k]) => k === key)?.[1] ?? '';

function toolSentence(run: HowRun): string {
  const how = field(run, 'settledToolCalls[0]', 'execution');
  if (run.tool.kind === 'threw') {
    return `The tool threw “${run.tool.text}”. The run goes on: the error becomes the tool’s result, and settledToolCalls says ${how}.`;
  }
  if (run.tool.kind === 'absent') {
    return `The tool found nothing and declared what it checked and what it did not. That declaration lands in coverageDeclared[0].`;
  }
  return `The tool-calls stage writes in one commit: the call started, it ${how}, the model’s request and the result ${run.tool.text}.`;
}

function checkSentence(run: HowRun): string {
  const words = STANDING_WORDS[run.standing] ?? run.standing;
  if (run.withheld) {
    const failed = run.plan?.fields.filter((f) => f.decision === 'checked-fail').map((f) => `${f.key}: ${f.reason}`) ?? [];
    return `${list(failed)}. Your app enforces, so the answer was withheld. Read later, the saved recording gives: ${words}.`;
  }
  if (run.standing === 'not-assessed') {
    const ran = run.checks.reduce((n, c) => n + c.ran, 0);
    const of = run.checks.reduce((n, c) => n + c.of, 0);
    return `${ran} of ${of} checks could run on this record. Standing: ${run.standing}, shown as “${words}”. That is neither a pass nor a failure.`;
  }
  if (run.standing === 'known') {
    return `Standing: known. That needs your app’s own check to pass in enforce mode, and here it did. Every field matched the tool result.`;
  }
  const reasons = run.reasons.map((r) => `${r.reason} (at ${r.entry})`);
  return `Standing: ${words.toLowerCase()}. ${run.reasons.length === 1 ? 'Reason' : 'Reasons'}: ${list(reasons)}.`;
}

export function captions(run: HowRun): Record<HowChapter, { readonly h: string; readonly s: string }> {
  const planned = run.plan !== undefined;
  const second = run.calls[1];
  return {
    ask: {
      h: 'You ask. The framework writes it down.',
      s: `The seed stage files your question as the first line: history[0], from a person. The model has not run yet.${planned ? ' Here seed also files the digest of your app’s check plan.' : ''}`,
    },
    context: {
      h: 'Before each call, it rebuilds what the model sees.',
      s: 'Instructions, messages and tools are put together fresh for every call. By default every registered tool is sent. Rules that fire this turn, and a skill’s instructions once the model opens it, are opt-in. None of this is evidence. The check reads the record, not this request.',
    },
    model: {
      h: 'The model asks for a tool. That is only words.',
      s: 'The request is filed in history as the model’s words. A request is not proof that anything happened.',
    },
    tool: {
      h: 'The tool runs. The framework records what happened.',
      s: toolSentence(run),
    },
    answer: {
      h: 'The model writes its answer. It is checked, never cited.',
      s: run.answer.heldBack
        ? `The model wrote ${run.answer.text}. With answer checks on, the stream holds these words back until the checks finish.`
        : `Before call ${second?.iteration ?? 2} the context was rebuilt, now with ${second?.messages.length ?? 0} messages. The model wrote “${run.answer.text}”. Its words are what a check looks at, never evidence for themselves.`,
    },
    plan: {
      h: 'Your app said in advance what must be checked.',
      s: planned
        ? `Before the model answered, your app named ${list(run.plan!.fields.map((f) => `${f.key} as ${f.kind}`))}, checked against the weather result. One versioned algorithm per field; the model cannot drop one or pick another. Each decision is its own recorded step. Missing evidence would leave a field unverified.`
        : 'Not in this run: the app named no fields, so nothing compares the answer’s values. Runs d and e have a plan.',
    },
    check: {
      h: 'The check reads only the record.',
      s: `${checkSentence(run)}${run.withheld ? '' : ' Read the saved recording again later: same standing.'}`,
    },
    account: {
      h: 'Explain this answer. Every line names who vouches.',
      s: 'accountForAnswer reads the saved recording back as fixed sentences, row by row. Each line names its voucher: the person, the library, your app, a tool by name, or the model. A line the model vouches for is the model’s word, not evidence.',
    },
    limits: {
      h: 'What it cannot do.',
      s: LIMITS.join(' '),
    },
  };
}
