/**
 * The words on /how-it-stands. Every value about a run (what the model asked for, what the gate said, a tool result, a
 * standing, a reason, a ledger count) is read from stands.json, which the generator writes from real runs. Only the
 * sentences around those values are written here.
 */
import { BADGE, STEP_WORDS, plainValues } from '../clay/words';
import { STANDING_WORDS } from '../how-it-works/copy';
import type { BoardRow } from '../clay/record';
import type { StandChapter } from './timeline';
import type { LedgerRow, StandData, StandLine, StandRun, StandRunId } from './types';

export { STANDING_WORDS };

/** Each run's name, as the runs below the film are headed. */
export const RUN_LABEL: Readonly<Record<StandRunId, string>> = {
  shape: 'A malformed call',
  rule: 'A permission rule',
  person: 'A check-in',
  gap: 'A declared gap',
  empty: 'An empty result',
  flag: 'An invented number',
  known: 'Your app’s check passes',
  fields: 'Field checks observe',
  none: 'Nothing set',
};

export const list = (items: readonly string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
export const times = (n: number) => (n === 0 ? 'not once' : n === 1 ? 'once' : `${n} times`);

/** `weather({"town":"SF"})` → `weather (town: SF)`. Unlike the other pages, the key matters here: it is what the check judged. */
export function plainAsk(text: string): string {
  const open = text.indexOf('(');
  if (open < 0 || !text.endsWith(')')) return text;
  try {
    const args = JSON.parse(text.slice(open + 1, -1)) as Record<string, unknown>;
    return `${text.slice(0, open)} (${Object.entries(args).map(([k, v]) => `${k}: ${String(v)}`).join(', ')})`;
  } catch {
    return text;
  }
}

/** One issue the argument check found, in plain words: `city missing`, `town not expected`. */
export function plainIssue([path, said]: readonly [string, string]): string {
  if (said.startsWith('expected required')) return `${path} missing`;
  if (said.startsWith('expected no additional properties')) return `${path} not expected`;
  return `${path}: ${said}`;
}

const valueOf = (run: StandRun, key: string) => run.gate?.fields.find(([k]) => k === key)?.[1] ?? '';
/** The argument check's issues, without the `enforced` flag. */
export const issuesOf = (run: StandRun) => (run.gate?.fields ?? []).filter(([k]) => k !== 'enforced').map(plainIssue);

const parse = <T,>(text: string): T | undefined => {
  try {
    return JSON.parse(text) as T;
  } catch {
    return undefined;
  }
};
const whats = (items: readonly { what: string }[] | undefined) => list((items ?? []).map((item) => item.what));

/** One line of the record as one short sentence anyone can read. Every value in it comes from the line. */
export function plainLine(line: StandLine, run: StandRun): string {
  if (line.key === 'llmLatestContent') return `Model answered: ${plainValues(line.value)}`;
  if (line.from === 'person') return `You asked: ${line.value}`;
  if (line.from === 'model') return `Model asked for: ${plainAsk(line.value)}`;
  switch (line.key) {
    case 'history':
      /* A refusal the framework filed in the tool's place: the tool did not run. */
      if (line.from === 'framework') return run.id === 'shape' ? `Refused, not run: ${list(issuesOf(run))}` : `Refused, not run: ${valueOf(run, 'result') === 'deny' ? 'permission denied' : line.value}`;
      if (line.value === '[]') return 'Tool result: nothing';
      return `Tool result: ${plainValues(line.value)}`;
    case 'coverageDeclared': {
      const said = parse<{ kind?: string; checked?: { what: string }[]; notChecked?: { what: string }[] }>(line.value);
      return `Tool said: ${said?.kind === 'absence' ? 'found nothing; ' : ''}checked ${whats(said?.checked)}, did not check ${whats(said?.notChecked)}`;
    }
    case 'pausedToolCallId':
      return 'Paused: waiting on a person before the tool runs';
    case 'unsupportedValues': {
      const said = parse<{ values?: { value: string }[] }>(line.value);
      return `Names and numbers: ${list((said?.values ?? []).map((v) => v.value))} in no tool result`;
    }
    case 'answerValidation': {
      const said = parse<{ status?: string; checked?: number }>(line.value);
      return line.from === 'app' ? `Your app’s check: ${said?.status ?? ''}` : `Field checks: ${said?.status ?? ''}, ${said?.checked ?? 0} run`;
    }
    default:
      return line.value;
  }
}

/** The board's rows for one run. The record is complete before the stop shows it, so every line is there at once. */
export const rowsOf = (run: StandRun): BoardRow[] =>
  run.board.map((line) => ({ id: line.id, from: line.from, text: plainLine(line, run), badge: BADGE[line.from], step: STEP_WORDS[line.stage] ?? line.stage, when: -1 }));

/** A reason the standing gave, in plain words. Its code stays beside it, smaller. */
export function plainReason(reason: string, run: StandRun): string {
  switch (reason) {
    case 'call-not-completed':
      return 'a tool call did not complete';
    case 'asked':
      return 'a question is waiting on a person';
    case 'coverage-gap': {
      const line = run.board.find((l) => l.key === 'coverageDeclared');
      const said = line ? parse<{ notChecked?: { what: string }[] }>(line.value) : undefined;
      return `the tool did not check ${whats(said?.notChecked) || 'everything'}`;
    }
    case 'declared-absent':
      return 'the tool said it found nothing';
    case 'empty-undeclared':
      return 'the tool returned nothing and did not say what it searched';
    case 'value-unsupported':
      return `${list(run.unsupported?.values ?? [])} appear in no tool result`;
    default:
      return reason;
  }
}

/** A standing, in its word, with what it rests on. */
export function plainStanding(run: StandRun): string {
  if (run.reasons[0]) return list(run.reasons.map((r) => plainReason(r.reason, run)));
  if (run.standing === 'known') return 'your app’s enforcing check passed';
  if (run.standing === 'consistent') return 'checks ran and found nothing against it';
  if (run.standing === 'not-assessed') return 'nothing could be checked';
  return '';
}

/** The library's own integrity checks, by name, in plain words. */
export const LEDGER_PLAIN: Readonly<Record<string, string>> = {
  'invariant-violation': 'Two things the run was given that cannot both be true',
  'dangling-reference': 'A tool still offered after its evidence left the window',
  'unsupported-argument': 'A value the model chose for a call that nothing showed it',
  'unsupported-claim': 'The answer against facts the tools settled',
  'empty-lookup': 'A lookup on the run’s own id that came back empty',
  'column-type-mismatch': 'Rows that do not match their declared types',
  'missing-column': 'A declared column that never arrived',
  'prior-turn-evidence': 'An answer resting only on an earlier turn',
};
/** The four dispositions a check files, in plain words. */
export const DISPOSITION_WORDS: Readonly<Record<string, string>> = {
  'checked-pass': 'passed',
  'checked-fail': 'failed',
  'not-applicable': 'not applicable',
  unreachable: 'could not run',
};
/** One ledger row as its counts: `passed 2`, `not applicable 1`. */
export function ledgerCounts(row: LedgerRow): readonly (readonly [string, number])[] {
  return (
    [
      ['passed', row.checked - row.findings],
      ['failed', row.findings],
      ['not applicable', row.notApplicable],
      ['could not run', row.unreachable],
    ] as const
  ).filter(([, n]) => n > 0);
}
/** The run whose ledger stop 7 shows. */
export const LEDGER_RUN: StandRunId = 'fields';

/** Stop 5: the three checks your app can put on the answer. Their results are the runs'. */
export interface AnswerCheck {
  readonly run: StandRunId;
  readonly name: string;
  readonly api: string;
  readonly compares: string;
  readonly decides: string;
  readonly mode: string;
}
export const ANSWER_CHECKS: readonly AnswerCheck[] = [
  { run: 'fields', name: 'Field checks', api: '.answerVerification()', compares: 'each answer field against the tool’s reading', decides: 'code', mode: 'opt-in · observes by default' },
  { run: 'flag', name: 'Names and numbers', api: '.namesAndNumbersFromEvidence()', compares: 'names and numbers in the answer against tool results', decides: 'code', mode: 'opt-in · then flags by default' },
  { run: 'known', name: 'Your app’s check', api: '.answerValidation()', compares: 'anything you write', decides: 'your code', mode: 'opt-in · enforces by default' },
];
/** What each answer check's run gave, in plain words. */
export function answerResult(check: AnswerCheck, data: StandData): string {
  const run = data.runs[check.run];
  if (check.run === 'flag') return `flagged ${list(run.unsupported?.values ?? [])}`;
  const rows = run.validation?.checks ?? [];
  const passed = rows.filter((row) => row.disposition === 'checked-pass').length;
  return `${run.validation?.status ?? ''}: ${passed} of ${rows.length}`;
}

/** Stop 6: the standing, as the rule decides it, in order. Each rung names the run that landed on it. */
export const RULE: readonly { readonly standing: string; readonly when: string; readonly run: StandRunId }[] = [
  { standing: 'ask', when: 'Any reason is a question waiting on a person', run: 'person' },
  { standing: 'not-sure', when: 'The record holds any other reason', run: 'gap' },
  { standing: 'known', when: 'No reason, and your app’s enforcing check passed', run: 'known' },
  { standing: 'consistent', when: 'No reason, and a check ran with nothing against it', run: 'fields' },
  { standing: 'not-assessed', when: 'Nothing could be checked, or the record was kept out', run: 'none' },
];

/** Who decides at each stop, whether it is on, and the API, quietly. */
export const WHO: Readonly<Partial<Record<StandChapter, { readonly decides: string; readonly on: string; readonly api: string }>>> = {
  shape: { decides: 'code', on: 'on by default', api: "inputSchema · toolArgValidation: 'enforce'" },
  rule: { decides: 'your rule, in code', on: 'opt-in', api: 'permissionChecker · PermissionPolicy' },
  person: { decides: 'a person', on: 'opt-in', api: "checkIn: 'always' · .checkIn()" },
  result: { decides: 'the tool declares, code reads it', on: 'the tool opts in', api: 'absent() · coverage()' },
};

export const LIMITS: readonly string[] = [
  'It compares claims with the record, not with the world. A false sentence built from real values can pass.',
  'A tool’s declarations are trusted. A tool that misstates what it checked gets an honest-looking standing.',
  '“Known” is only as good as your app’s own check. The library cannot see how it decided.',
  'Most checks are opt-in. A check that is off compares nothing, and the standing says so: not checked.',
  'The model here is scripted. This shows how the checks behave, not how often a real model trips them.',
];

export function captions(data: StandData): Record<StandChapter, { readonly h: string; readonly s: string }> {
  const { shape, rule, person, gap, empty, flag, known, fields } = data.runs;
  const words = (run: StandRun) => STANDING_WORDS[run.standing] ?? run.standing;
  const firstLine = (text = '') => text.split('\n')[0] ?? '';
  const ledger = data.runs[LEDGER_RUN].ledger;
  const met = ledger.filter((row) => row.checked > 0);
  const idle = ledger.filter((row) => row.checked === 0 && row.notApplicable > 0);
  return {
    shape: {
      h: 'Calling a tool: is the call well formed?',
      s: `The model asked for ${plainAsk(shape.gate?.asked ?? '')}. The tool takes a city and nothing else, and this check is on by default, so the tool did not run. The model was sent back: “${firstLine(shape.gate?.sentBack)}” It asked again with ${plainAsk(shape.calls[1] ?? '')}, and the tool ran ${times(shape.toolRan)}. The refused call stays on the record, so the answer reads ${words(shape)}: ${plainStanding(shape)}.`,
    },
    rule: {
      h: 'Calling a tool: is this call allowed?',
      s: `Your app can pass a permission rule. This one lets the role search, nothing else. The model asked for ${plainAsk(rule.gate?.asked ?? '')}; the rule said ${valueOf(rule, 'result')}: “${valueOf(rule, 'rationale')}” The tool ran ${times(rule.toolRan)}. The model was told, and answered “${rule.answer ?? ''}” The answer reads ${words(rule)}: ${plainStanding(rule)}.`,
    },
    person: {
      h: 'Calling a tool: should a person say yes first?',
      s: `A tool can ask for a check-in. Before ${plainAsk(person.gate?.asked ?? '')} runs, the run stops and shows you what it will do: “${valueOf(person, 'willDo')}”. The tool ran ${times(person.toolRan)}; the record holds the pause. Read from the saved recording, the standing is ${words(person)}: ${plainStanding(person)}. Approve, and the tool runs; decline, and the model is told.`,
    },
    result: {
      h: 'Reading a result: what did the tool not check?',
      s: `Here the tool said it found nothing, and said what it checked and what it did not. That goes on the record as the tool’s own words, and each limit becomes a reason: ${list(gap.reasons.map((r) => plainReason(r.reason, gap)))}. The answer reads ${words(gap)}. An empty result that says nothing about its search is a reason too: ${plainReason(empty.reasons[0]?.reason ?? '', empty)}.`,
    },
    answer: {
      h: 'Giving the answer: your app’s checks.',
      s: `Three checks compare the answer with the record, each switched on by your app. Field checks matched each field to the tool’s reading and ${fields.validation?.status ?? ''}. Names and numbers found ${list(flag.unsupported?.values ?? [])} in no tool result and flagged them; the answer still went out. Your app’s own check ${known.validation?.status ?? ''}. Code decides each one. No model judges.`,
    },
    standing: {
      h: 'The standing: one word, and its reason.',
      s: `If any reason is a question waiting on a person, it is ${STANDING_WORDS.ask}; any other reason makes it ${STANDING_WORDS['not-sure']}. With no reason, your app’s enforcing check passing makes it ${STANDING_WORDS.known}. A check that ran with nothing against it makes it ${STANDING_WORDS.consistent}, which is not a verification. With nothing to check, or when the record was kept out (redacted), it is ${STANDING_WORDS['not-assessed']}. The same saved recording gives the same word later.`,
    },
    ledger: {
      h: '“No check ran” is a state.',
      s: `Every run also files a ledger of the library’s own integrity checks: for each one, how often it passed, failed, did not apply, or could not run. In the field-check run, ${met.length} met something and passed; ${idle.length} found nothing in their scope. Zero findings and zero checks are different things, and the ledger keeps them apart. It is its own record: the standing does not read this ledger, though the findings of those checks can become reasons on it.`,
    },
    limits: {
      h: 'What it cannot show.',
      s: LIMITS.join(' '),
    },
  };
}
