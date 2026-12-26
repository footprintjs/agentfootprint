/**
 * The words on /how-it-works. Every value about a run (a tool result, a standing,
 * a reason, an entry name) is read from runs.json, which the generator writes
 * from real runs. Only the sentences around those values are written here.
 */
import type { HowChapter } from './timeline';
import type { EntryFrom, HowRun, RecordEntry, RunId } from './types';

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
    return `The tool failed with “${run.tool.text}”. The run goes on: the error becomes the tool’s result, and the record notes how the call ended: ${how}.`;
  }
  if (run.tool.kind === 'absent') {
    return `The tool said it found nothing, and said what it checked and what it did not. The framework writes that down as the tool’s own statement.`;
  }
  return `The framework writes it all down at once: the call started, it ${how}, what the model asked for, and the result: ${plainValues(run.tool.text)}.`;
}

function checkSentence(run: HowRun): string {
  const words = STANDING_WORDS[run.standing] ?? run.standing;
  if (run.withheld) {
    const failed = run.plan?.fields.filter((f) => f.decision === 'checked-fail').map((f) => `${f.key} ${REASON_PLAIN[f.reason] ?? f.reason}`) ?? [];
    return `A field check failed: ${list(failed)}. Your app enforces its checks, so the answer was withheld. Read later, the saved recording gives: ${words}.`;
  }
  if (run.standing === 'not-assessed') {
    const ran = run.checks.reduce((n, c) => n + c.ran, 0);
    const of = run.checks.reduce((n, c) => n + c.of, 0);
    return `${ran} of ${of} checks could run on this record. The result: “${words}”. That is neither a pass nor a failure.`;
  }
  if (run.standing === 'known') {
    return `The result: ${words}. That needs your app’s own check to pass while your app enforces its checks, and here it did. Every field matched the tool result.`;
  }
  const reasons = run.reasons.map((r) => plainReason(r.reason, run));
  return `The result: ${words}. ${run.reasons.length === 1 ? 'Reason' : 'Reasons'}: ${list(reasons)}.`;
}

export function captions(run: HowRun): Record<HowChapter, { readonly h: string; readonly s: string }> {
  const planned = run.plan !== undefined;
  const second = run.calls[1];
  return {
    ask: {
      h: 'You ask. The framework writes it down.',
      s: `The framework writes down your question first, marked as from a person. The model has not run yet.${planned ? ' In this run it also saves a fingerprint of your app’s check plan.' : ''}`,
    },
    context: {
      h: 'Before each call, it rebuilds what the model sees.',
      s: 'Instructions, messages and tools are put together fresh for every call. By default every registered tool is sent. Rules that fire this turn, and a skill’s instructions once the model opens it, are opt-in. None of this is evidence. The check reads the record, not this request.',
    },
    model: {
      h: 'The model asks for a tool. That is only words.',
      s: 'The framework writes the request down as the model’s words. A request is not proof that anything happened.',
    },
    tool: {
      h: 'The tool runs. The framework records what happened.',
      s: toolSentence(run),
    },
    answer: {
      h: 'The model writes its answer. It is checked, never cited.',
      s: run.answer.heldBack
        ? `The model wrote “${plainValues(run.answer.text)}”. With answer checks on, these words are held back until the checks finish.`
        : `Before call ${second?.iteration ?? 2}, what the model sees was put together again, now with ${second?.messages.length ?? 0} messages. The model wrote “${run.answer.text}”. Its words are what a check looks at, never evidence for themselves.`,
    },
    plan: {
      h: 'Your app said in advance what must be checked.',
      s: planned
        ? `Before the model answered, your app named ${list(run.plan!.fields.map((f) => `${f.key} as ${f.kind}`))}, checked against the weather result. One fixed, versioned check per field; the model cannot drop one or pick another. Each decision is its own recorded step. Missing evidence would leave a field unverified.`
        : 'Not in this run: the app named no fields, so nothing compares the answer’s values. Runs d and e have a plan.',
    },
    check: {
      h: 'The check reads only the record.',
      s: `${checkSentence(run)}${run.withheld ? '' : ' Read the saved recording again later: same result.'}`,
    },
    account: {
      h: 'Explain this answer. Every line names who vouches.',
      s: '“Explain this answer” reads the saved recording back as fixed sentences, row by row. Each line names its voucher: the person, the library, your app, a tool by name, or the model. A line the model vouches for is the model’s word, not evidence.',
    },
    limits: {
      h: 'What it cannot do.',
      s: LIMITS.join(' '),
    },
  };
}

/* ── the record in plain words ─────────────────────────────────────────────────────────────────
 * The film shows every line of the record as one short sentence, built from that entry's own values in runs.json.
 * The exact keys and stage names stay in "Every line, as text" below, for developers, and as a quiet label. */

/** The small badge on a line: who it came from. */
export const BADGE: Record<EntryFrom, string> = {
  person: 'you',
  model: 'model’s words',
  tool: 'tool',
  'tool-declaration': 'tool',
  framework: 'framework',
  app: 'your app',
  verifier: 'field check',
};

/** The framework's steps, by the stage names the record uses. */
export const STEP_WORDS: Record<string, string> = {
  seed: 'Start',
  context: 'Get ready',
  'call-llm': 'Ask the model',
  'tool-calls': 'Use the tool',
  'sf-route': 'Decide next',
  Final: 'Check',
};
/** The step that wrote an entry, in plain words. Each field decision of the Final step is its own stage. */
export const stepOf = (entry: RecordEntry) => (entry.log === 'final' ? STEP_WORDS.Final! : STEP_WORDS[entry.stage] ?? entry.stage);

/** A field check's reason, in plain words. */
export const REASON_PLAIN: Record<string, string> = {
  'matches-read': 'matches the tool',
  'differs-from-read': 'differs from the tool',
};

const valueOf = (entry: RecordEntry | undefined, key: string) => entry?.fields.find(([k]) => k === key)?.[1];
/** The tool's name, as the record holds it. */
export const toolNameOf = (run: HowRun) => run.entries.flatMap((e) => e.fields).find(([k]) => k === 'toolName')?.[1] ?? 'the tool';

/** `{"city":"SF","tempF":72}` → `SF, 72°F`. A declared absence → what it found. Anything else stays as it is. */
export function plainValues(text: string): string {
  try {
    const value = JSON.parse(text) as unknown;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const record = value as Record<string, unknown>;
      if (record.af_absent === true) return String(record.outcome ?? 'nothing found').replaceAll('_', ' ');
      return Object.entries(record).map(([k, v]) => (typeof v === 'number' && /F$/.test(k) ? `${v}°F` : String(v))).join(', ');
    }
  } catch {
    /* not JSON, or cut short by the record: a declared absence still says what it found */
    if (text.startsWith('{"af_absent":true')) return (/"outcome":"([^"]+)"/.exec(text)?.[1] ?? 'nothing found').replaceAll('_', ' ');
  }
  return text;
}
/** `weather({"city":"SF"})` → `weather (SF)`. */
export function plainCall(text: string): string {
  const open = text.indexOf('(');
  if (open < 0 || !text.endsWith(')')) return text;
  return `${text.slice(0, open)} (${plainValues(text.slice(open + 1, -1))})`;
}
/** The field a check is about: `tempF:tool-measurement@1` → `tempF`. */
const fieldOfCheck = (entry: RecordEntry | undefined) => valueOf(entry, 'id')?.split(':')[0] ?? '';
/** A check's disposition, in plain words. */
const passed = (disposition: string | undefined) => (disposition === 'checked-pass' ? 'passed' : disposition === 'checked-fail' ? 'failed' : disposition ?? '');

/** One record entry as one short sentence anyone can read. Every value in it comes from the entry itself. */
export function plainLine(entry: RecordEntry, run: HowRun): string {
  const v = (key: string) => valueOf(entry, key) ?? '';
  switch (entry.key) {
    case 'verificationPlanPin':
      return 'Your app’s check plan: saved';
    case 'enteredToolCalls':
      return `Tool started: ${toolNameOf(run)}`;
    case 'settledToolCalls':
      if (v('execution') === 'threw') return 'Tool failed';
      return `Tool finished: ${v('execution')}${v('empty') === 'declared-absent' ? ', said it found nothing' : ''}`;
    case 'coverageDeclared':
      return `Tool said: checked ${v('checked')}, did not check ${v('notChecked')}`;
    case 'answerValidation':
      if (entry.from === 'app') return `Your app’s check: ${passed(v('disposition'))}`;
      if (entry.from === 'verifier') return `Field check: ${fieldOfCheck(entry)} ${REASON_PLAIN[v('reason')] ?? v('reason')}`;
      return `Answer checks: ${v('status')}, ${v('checked')} run, ${v('failed')} failed`;
    case 'standVerifierDecision': {
      const check = run.entries.find((e) => e.id === entry.points);
      return `Decision on ${fieldOfCheck(check)}: ${passed(valueOf(check, 'disposition'))}`;
    }
    case 'history':
      if (entry.from === 'person') return `You asked: ${v('content')}`;
      if (entry.from === 'model') return `Model asked for: ${plainCall(v('toolCalls'))}`;
      if (v('toolResultExecution') === 'threw') return `Tool error: ${v('content')}`;
      return `Tool result: ${plainValues(v('content'))}`;
    default:
      return entry.key;
  }
}

/** A reason the check gave, in plain words. The reason's code stays beside it, smaller. */
export function plainReason(reason: string, run: HowRun): string {
  switch (reason) {
    case 'coverage-gap':
      return `the tool did not check ${valueOf(run.entries.find((e) => e.key === 'coverageDeclared'), 'notChecked') ?? 'everything'}`;
    case 'declared-absent':
      return 'the tool said it found nothing';
    case 'call-not-completed':
      return 'the tool call did not complete';
    case 'answer-check-failed': {
      const failed = run.entries.filter((e) => e.from === 'verifier' && valueOf(e, 'disposition') === 'checked-fail');
      return `an answer check failed${failed.length ? `: ${list(failed.map((e) => `${fieldOfCheck(e)} ${REASON_PLAIN[valueOf(e, 'reason') ?? ''] ?? ''}`.trim()))}` : ''}`;
    }
    default:
      return reason;
  }
}

/** The standing stamp's plain line: its first reason, or what it rests on. */
export function plainStanding(run: HowRun): string {
  if (run.reasons[0]) return plainReason(run.reasons[0].reason, run);
  if (run.standing === 'known') return 'your app’s checks passed';
  if (run.standing === 'not-assessed') return 'no check applied to this answer';
  return '';
}

/** How the app's plan is run, in plain words. */
export const MODE_WORDS: Record<string, string> = {
  enforce: 'Your app enforces these checks',
};
