/**
 * The words on /how-it-works. Every value about a run (a tool result, a standing,
 * a reason, an entry name) is read from runs.json, which the generator writes
 * from real runs. Only the sentences around those values are written here.
 */
import { BADGE, STEP_WORDS, plainCall, plainValues } from '../clay/words';
import type { HowChapter } from './timeline';
import type { EntryFrom, HowRun, RecordEntry, RunId } from './types';

/* The record's vocabulary (badges, step names, values in plain words) is shared with /how-we-debug: clay/words.ts. */
export { BADGE, STEP_WORDS, plainCall, plainValues };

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

/** A line the check wrote itself: the Final step's log holds its own decisions, which it outputs and does not read. */
export const checksOwn = (entry: Pick<RecordEntry, 'log'>) => entry.log === 'final';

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
  return `After it runs, the framework writes down how the call ended (${how}), what the model asked for and the result: ${plainValues(run.tool.text)}.`;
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
  const checking = run.plan !== undefined;
  const second = run.calls[1];
  const tool = toolNameOf(run);
  return {
    stage: {
      h: 'Light from your app opens a stage.',
      s: `On it stand the model, two tools (${list(run.calls[0]?.tools ?? [])}) and the framework, drawn as a postman. He carries every message, and he writes down what happens in the record at the top.`,
    },
    ask: {
      h: 'You ask. The postman writes it down and takes it to the model.',
      s: `The first line of the record is your question, marked as from a person. Its tag shows what the model sees: the instructions, the tools offered and the conversation so far.${checking ? ' In this run your app also saved a fingerprint of the checks it will run.' : ''}`,
    },
    tool: {
      h: 'The model asks for a tool. That is only words.',
      s: `The model’s reply goes on the record first, as its words. The postman carries the request to the ${tool} tool. He notes that the call started before the tool runs. ${toolSentence(run)}`,
    },
    back: {
      h: 'The result goes back to the model.',
      s: `The lines he writes on the way show in the record as being written. When he hands the result over, the step ends and they are written together. The model’s request is kept as the model’s words, dimmer: a request is not proof that anything happened.`,
    },
    answer: {
      h: 'The model writes its answer. It is checked, never cited.',
      s: run.answer.heldBack
        ? `The model wrote “${plainValues(run.answer.text)}”, and the record keeps it as the model’s words. With answer checks on, these words are held back until the checks finish.`
        : `Before call ${second?.iteration ?? 2}, what the model sees was put together again, now with ${second?.messages.length ?? 0} messages. The model wrote “${run.answer.text}”, and the postman takes it to your app.`,
    },
    check: {
      h: checking ? 'Your app turned checking on. The check reads only the record.' : 'This app did not turn checking on.',
      s: checking
        ? `Your app named ${list(run.plan!.fields.map((f) => f.key))} to check against the weather result. The check ticks each field it really compared. ${checkSentence(run)}`
        : `No field checks ran, so no one ticks the lines. ${checkSentence(run)} Read the saved recording again later: same result.`,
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
    /* the model's reply as the call stage committed it, when the call ended: its words, never a fact */
    case 'llmLatestToolCalls':
      return `Model replied: call ${v('toolCalls')}`;
    case 'llmLatestContent':
      return run.withheld ? `Model replied, withheld from you: ${plainValues(v('content'))}` : `Model replied: ${plainValues(v('content'))}`;
    case 'history':
      if (entry.from === 'person') return `You asked: ${v('content')}`;
      if (entry.from === 'model') return `Added to the conversation: model asked for ${plainCall(v('toolCalls'))}`;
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
