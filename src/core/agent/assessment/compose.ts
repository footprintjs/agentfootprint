/**
 * assessment/compose — the answer's standing as ONE line for the person, under
 * its own opt-in arm (`.answerLayer({ standingLine: true })`).
 *
 * Pattern: Lens. A pure composer over the standing as data
 *          (`AnswerAssessmentData`, the projection the answer layer files on
 *          `turn_end` and on `agentfootprint.answer.assessed`) and the values
 *          a tool's rule assumed this turn (the same `AssumedLine`s the
 *          "Assumed" block prints — `arguments/serve/assumed.ts` · `assumedLinesFor`).
 *          One closed, versioned table of words; nothing here reads the run.
 * Role:    core/ layer leaf of the answer layer (honesty layer 4). Loaded only
 *          by the layer's stage (`assessment/stage.ts`), which is itself
 *          loaded through `import()` under the arm — a plain agent's graph
 *          never carries it.
 * Emits:   N/A.
 *
 * ## What the line may say
 *
 * The owner's five words come from the fold, in precedence order — ask >
 * not sure > known > consistent > not assessed. Consistent never means
 * "verified". A reason is named by what the record holds, in the past tense of
 * the run that holds it. Assumed arguments use the tool's own argument view,
 * as in the "Assumed" block. A declared time claim can add a library-written
 * sentence from retained intervals.
 *
 * ## What it never does
 *
 * It never edits the model's reply. The line is appended after it by the
 * final branch's one composer (`semantics/coverage/answer.ts` ·
 * `composeAnswerWithCoverage`), under the separator the limits block uses, and
 * only on a PROSE answer: a typed answer (`.outputSchema()`) is JSON, and the
 * builder refuses the line beside it — as it refuses the line beside
 * `.answerValidation()`, which judges exact bytes.
 */

import { namedCalls, readDisplayName } from '../../../lib/displayName.js';
import { inertCode } from '../scripts/inert.js';
import { assumedClauses, type StandingAssumedValue } from './assumedValues.js';
import { sourceConsultationClause } from './choose/sourceConsultation.js';
import { declaredStandingClause } from './declaredStandingWords.js';
import {
  callNotCompletedClause,
  unfinishedWorkClause,
  withPrintedOutputCounts,
} from './callStandingWords.js';
import { windowDropClause } from './results/window/stage.js';
import { recordedStandingNameVariants, type StandingNames } from './standingFacts.js';
import { LIBRARY_LIMIT_WORDS, INCOMPLETE_LIMIT_WORDS } from './results/library-did/stage.js';
import type { AnswerAssessment, AssessmentCheck, AssessmentReason } from './types.js';
import { answerReviewRecordOf } from '../answerReview/options.js';
import type { AnswerReviewRecord } from '../answerReview/types.js';

export { standingDisplayNames } from './compose/displayNames.js';

export { assumedValuesSourceOf, type StandingAssumedValue } from './assumedValues.js';
export { settledSiblingWitness } from './callStandingWords.js';
export { reasonUsesToolWords } from './reasonDetails.js';
export {
  sourcesByReason,
  standingFactsOf,
  unreachableWitnessGroups,
  type StandingNames,
} from './standingFacts.js';

/**
 * Bumped whenever any word of the tables below changes. 2: the named clauses
 * (`NAMED_REASON_WORDS`) and the assumed clause's named form — said only for a
 * call whose tool declares a `displayName`; every version-1 line is unchanged.
 * 3: the `script-unmatched` clause and the `script-match` check's word; every
 * version-2 line is unchanged. 4: the integrity findings' and the unsettled
 * claim's clauses; every version-3 line is unchanged. 5: the recorded outcomes
 * of calls that did not complete. 6: an admitted unfinished status and a step skipped on advance.
 * 7: dispatch proof gaps. 8: older conflicts with unplaced readings.
 * 9: independent check causes are shown together, and replay keeps older attribution.
 * 10: current-turn window removals.
 * 11: witnessed offers for declared sources that were left unchecked.
 * 12: the missing column on a cited source.
 * 13: an accepted request left out a declared source holder.
 * 14: the retained scope of a declared time claim.
 * 15: operational and absence claims without a bound check.
 */
export const STANDING_LINE_VERSION = 15;

/**
 * WHEN the line is said — `.answerLayer({ standingLine: { when } })`:
 *
 * - `'always'` — on every prose answer (`standingLine: true` is this);
 * - `'unless-consistent'` — every standing but `consistent`;
 * - `'not-sure-or-ask'` — only `not-sure` and `ask`.
 *
 * `ask` is said in every mode. The mode decides only whether the LINE is
 * appended: the standing travels as data in every mode
 * (`turn_end.answerAssessment`, `agentfootprint.answer.assessed`), the limits
 * block is appended whether or not the line is, and the answer the run
 * returns, saves and emits is one string — so memory keeps exactly what was
 * delivered. No line is never a verdict: under `'not-sure-or-ask'` it means
 * no reason fired, which includes "nothing could be checked".
 */
export type StandingLineWhen = 'always' | 'unless-consistent' | 'not-sure-or-ask';

/** The standings each mode leaves the line off for — `ask` is in none of them. */
const LEFT_UNSAID: Readonly<Record<StandingLineWhen, readonly AnswerAssessment['standing'][]>> =
  Object.freeze({
    always: [],
    'unless-consistent': ['consistent'],
    'not-sure-or-ask': ['consistent', 'not-assessed', 'known'],
  });

// FOLD · the one choice of whether the line is appended for a standing
// consumers read this and never re-derive it: assessment/stage.ts · assessAnswerStage
/**
 * Whether `when` appends the line for an answer of `standing`. Never decides
 * anything else: the standing, its data and the limits block are the same in
 * every mode.
 *
 * @example
 * ```ts
 * standingLineSaid('not-sure-or-ask', 'consistent'); // false — no line; the data still travels
 * standingLineSaid('not-sure-or-ask', 'ask');        // true — `ask` is said in every mode
 * ```
 */
export function standingLineSaid(
  when: StandingLineWhen,
  standing: AnswerAssessment['standing'],
): boolean {
  return !LEFT_UNSAID[when].includes(standing);
}

/** `raiseOn` narrows eligibility for a not-sure line and leaves its clauses intact. */
export function standingLineDisposition(
  when: StandingLineWhen | undefined,
  assessed: AnswerAssessment,
  raiseOn?: readonly AssessmentReason[],
): 'off' | 'omitted-by-raise-on' | 'show' {
  if (when === undefined || !standingLineSaid(when, assessed.standing)) return 'off';
  if (
    raiseOn !== undefined &&
    assessed.standing === 'not-sure' &&
    !assessed.reasons.some(({ reason }) => raiseOn.includes(reason))
  )
    return 'omitted-by-raise-on';
  return 'show';
}

/**
 * The line's first words, one per standing — the owner's words. They are
 * plain words a model can write too, so a reader of the answer text never
 * matches on them alone: the answer account finds the line by rebuilding the
 * WHOLE line from the run's record (`answer-account/facts/standing.ts` ·
 * `standingLines`, through `standingLineOf`).
 */
export const STANDING_LINE_OPENINGS: Readonly<Record<AnswerAssessment['standing'], string>> =
  Object.freeze({
    ask: 'Ask — ',
    'not-sure': 'Not sure — ',
    known: 'Known — ',
    consistent: "Consistent with the run's record — ",
    'not-assessed': 'Not assessed — ',
  });

/** The answer's standing as data — the projection filed on `turn_end` and on the event. */
export interface AnswerAssessmentData {
  readonly assessment: AnswerAssessment['assessment'];
  readonly standing: AnswerAssessment['standing'];
  readonly reasons: readonly AssessmentReason[];
  readonly checked: readonly {
    readonly layer: AnswerAssessment['checked'][number]['layer'];
    readonly check: AssessmentCheck;
    readonly ran: number;
    readonly of: number;
  }[];
  /** `.answerReview()`'s record — present only when the agent armed the review. */
  readonly review?: AnswerReviewRecord;
}

/**
 * The projection of one fold — names, enums and counts only: the value, its
 * rendering, the reason KINDS and the checks that ran. No witness pointer, no
 * digest, no value.
 */
export function assessmentDataOf(a: AnswerAssessment): AnswerAssessmentData {
  return {
    assessment: a.assessment,
    standing: a.standing,
    reasons: a.reasons.map((r) => r.reason),
    checked: a.checked.map((c) => ({ layer: c.layer, check: c.check, ran: c.ran, of: c.of })),
    ...(a.review !== undefined && { review: { ...a.review } }),
  };
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const owns = (table: object, key: unknown): boolean =>
  typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key);

const ASSESSMENTS: readonly AnswerAssessment['assessment'][] = [
  'known',
  'unrefuted',
  'unknown',
  'not-applicable',
];

// FOLD · the one reader of the standing as data off a RECORD (`turn_end.answerAssessment`)
// consumers read this and never re-derive it: answer-account/facts/standing.ts · appendedStandingLine
/**
 * The standing as data read back off a record — `turn_end.answerAssessment`
 * as a recording holds it — or `undefined` unless every field is in this
 * version's vocabulary (a value, a standing with an opening, known reason
 * kinds, checks with counts). A fresh copy, field by field.
 */
export function assessmentDataFrom(value: unknown): AnswerAssessmentData | undefined {
  if (!isRecord(value)) return undefined;
  const { assessment, standing, reasons, checked } = value;
  const review = value.review === undefined ? undefined : answerReviewRecordOf(value.review);
  if (value.review !== undefined && review === undefined) return undefined;
  if (!ASSESSMENTS.includes(assessment as AnswerAssessment['assessment'])) return undefined;
  if (!owns(STANDING_LINE_OPENINGS, standing)) return undefined;
  if (!Array.isArray(reasons)) return undefined;
  if (!reasons.every((r) => r === 'argument-assumed' || owns(REASON_WORDS, r))) return undefined;
  if (!Array.isArray(checked)) return undefined;
  const ran: AnswerAssessmentData['checked'][number][] = [];
  for (const c of checked as readonly unknown[]) {
    if (!isRecord(c) || !owns(CHECK_WORDS, c.check)) return undefined;
    const { layer, ran: count, of } = c;
    if (typeof layer !== 'number' || typeof count !== 'number' || typeof of !== 'number') {
      return undefined;
    }
    ran.push({
      layer: layer as AnswerAssessment['checked'][number]['layer'],
      check: c.check as AssessmentCheck,
      ran: count,
      of,
    });
  }
  return {
    assessment: assessment as AnswerAssessment['assessment'],
    standing: standing as AnswerAssessment['standing'],
    reasons: [...(reasons as readonly AssessmentReason[])],
    checked: ran,
    ...(review !== undefined && { review }),
  };
}

/**
 * Whether a before-tool rewrite with no declared origin fired
 * `argument-assumed` — the fold's witness that points at `middlewareDecisions`
 * rather than at a row. The line then names it once, without a value.
 */
export function rewrittenBehind(assessed: AnswerAssessment): boolean {
  return assessed.reasons.some(
    (r) =>
      r.reason === 'argument-assumed' &&
      r.witness.some((w) => w.kind === 'state' && w.key === 'middlewareDecisions'),
  );
}

/**
 * How many reason clauses the line prints before it folds the rest into a
 * count. The assumed clauses are never counted and never cut: beside
 * `.limitsTravelWithTheAnswer()` the line REPLACES the "Assumed" block, which
 * prints every assumed value, so a cut there would drop a value the person
 * would otherwise have read. A fold's distinct reason kinds stay under the cap
 * on their own; it bounds a hand-built projection.
 */
const MAX_CLAUSES = 12;

const CHECK_WORDS: Readonly<Record<AssessmentCheck, string>> = {
  'argument-rules': 'argument rules',
  'argument-sources': 'argument sources',
  'tool-coverage': 'tool coverage',
  'result-shape': 'what came back',
  'result-period': 'the time each result covered',
  'names-and-numbers': 'names and numbers',
  'script-match': 'scripts shown',
  'answer-checks': "the app's answer checks",
};

const REASON_WORDS: Readonly<Record<Exclude<AssessmentReason, 'argument-assumed'>, string>> = {
  asked: 'a question the run asked is still waiting for its answer',
  'argument-asked': 'the run asked you for values its calls need, and the answer has not come yet',
  'source-not-consulted': sourceConsultationClause([]),
  'argument-unverified':
    'a value a call ran with came from the model, with no source on the record',
  'argument-read':
    'a value a call ran with was read into your words: the quoted words are on the record, the value is not in them',
  'value-contingent':
    'a value a call ran with was taken from a result the model itself had set aside',
  'call-not-completed': 'a call did not complete',
  'result-withheld': 'a result was kept out by a rule',
  ...LIBRARY_LIMIT_WORDS,
  'result-dropped-from-window':
    'a result from this turn was dropped from the conversation before the answer',
  'memory-retrieval-timeout': 'a memory search timed out',
  'memory-retrieval-excluded':
    'retrieval filters and budgets excluded all returned memory candidates',
  'work-not-finished': 'a tool reported unfinished work',
  'coverage-gap': 'a tool said there is ground it did not check or cannot cover',
  'declared-absent': 'a tool said nothing matched',
  'empty-undeclared': 'a lookup came back empty without saying what it searched',
  'period-not-held': "a tool's data does not reach the time the question asked about",
  'period-partly-held': "a tool's data covers only part of the time the question asked about",
  'period-unknown': 'a tool could not say what time its data covers',
  'period-undeclared': 'a tool did not say what time its result covers',
  'period-differs-from-asked': 'a tool read a different stretch of time than the one asked about',
  'period-beyond-retention': 'the time asked about is older than a tool declares its source keeps',
  'sources-conflict': 'two results the answer stood on disagree',
  'value-unsupported': 'names or numbers in the answer appear in no tool result',
  'value-survived-revision':
    'names or numbers in the answer appear in no tool result, even after one revision',
  'derived-from-reading':
    "a time in the answer is the library's own spelling of your words, not something you said or a tool returned",
  'script-unmatched':
    'a script shown in the answer matches no submission of this turn on the record',
  'stopped-early': 'the run stopped before the model finished',
  'answer-output-limit': "the answer was cut off at the model's output limit",
  'steps-unfinished': "the answer came before the skill's declared steps finished",
  'step-skipped': 'a declared step was skipped',
  'negative-prose-unverified': 'model prose was not verified for negative claims',
  'invariant-violation': "the tools offered to the model contradict the run's own record of them",
  'unsupported-argument': 'a value a call ran with appears nowhere the run served the model',
  'column-type-mismatch': "a tool's rows hold a different type than the tool declares",
  'missing-column': 'a column a tool declares is in none of its rows',
  'ungrounded-entity': 'the cited result did not include the requested column',
  'unsupported-claim': "a field of the answer does not agree with a fact the run's tools settled",
  'claim-unsettled': 'a claim in the answer could not be compared with what the tools settled',
  'claim-exceeds-search': 'a negative claim exceeds the recorded search',
  'declaration-overclaimed': 'a tool declaration overstates what was checked',
  'answer-check-failed': "the app's answer checks failed this answer",
  'check-unreachable': "the app's answer checks could not reach a verdict on this answer",
};

/** One reason's clause, as the line words it (`answerReview/carrier.ts`); an assumed value in fixed words. */
export function reasonWordsOf(reason: AssessmentReason): string {
  return reason === 'argument-assumed'
    ? 'a value a call ran with was assumed by a rule, not given'
    : REASON_WORDS[reason];
}

/**
 * The same clauses with their calls NAMED — one per reason that rests on
 * calls, `{who}` being the calls in the app's own words (`lib/displayName.ts`
 * · `namedCalls`: the declared names, the rest counted — "loading the attached
 * data and 1 other call"). Used only when at least one of the reason's calls
 * declares a `displayName`; otherwise the clause above is said, word for word.
 * Each says what the record holds about those calls — never which part of the
 * answer leans on them, and never that the rest of it is unaffected. Written
 * with no pronoun that must agree with `{who}`, which may name one call or
 * several.
 */
const NAMED_REASON_WORDS: Readonly<
  Partial<Record<Exclude<AssessmentReason, 'argument-assumed'>, (who: string) => string>>
> = {
  'argument-unverified': (who) =>
    `${who} ran with a value from the model, with no source on the record`,
  'argument-read': (who) =>
    `${who} ran with a value read into your words: the quoted words are on the record, the value is not in them`,
  'value-contingent': (who) =>
    `a value came from ${who}, whose results the model itself had set aside`,
  'coverage-gap': (who) => `${who} declared ground that was not checked or cannot be covered`,
  'declared-absent': (who) => `${who} reported no matching results`,
  'empty-undeclared': (who) => `${who} came back empty without saying what was searched`,
  'period-not-held': (who) =>
    `${who} read data that does not reach the time the question asked about`,
  'period-partly-held': (who) =>
    `${who} read data that covers only part of the time the question asked about`,
  'period-unknown': (who) => `${who} could not say what time the data covers`,
  'period-undeclared': (who) => `${who} did not say what time was covered`,
  'period-differs-from-asked': (who) =>
    `${who} read a different stretch of time than the one asked about`,
  'period-beyond-retention': (who) =>
    `${who} asked about time older than the source is declared to keep`,
  'sources-conflict': (who) => `results from ${who} disagree`,
  'declaration-overclaimed': (who) => `${who} declared more than was checked`,
  'unsupported-argument': (who) => `${who} ran with a value the run never served the model`,
  'column-type-mismatch': (who) => `${who} returned rows with a different type than declared`,
  'missing-column': (who) => `${who} returned rows without a declared column`,
};

// FOLD · the one reader of the line's display names off a RECORD (`turn_end.standingLineNames`)
// consumers read this and never re-derive it: answer-account/facts/standing.ts · appendedStandingLine
/**
 * The words a record kept for the line — registered tool name → display name,
 * as `turn_end.standingLineNames` holds them — or `undefined` unless every
 * entry is one a person may read, exactly as the stage filed it (the rule
 * `defineTool` holds a `displayName` to, trimmed). A fresh map, entry by
 * entry.
 */
export function standingNamesFrom(value: unknown): ReadonlyMap<string, string> | undefined {
  if (!isRecord(value)) return undefined;
  const names = new Map<string, string>();
  for (const [tool, words] of Object.entries(value)) {
    const read = readDisplayName(words);
    if (read === undefined || read !== words) return undefined;
    names.set(tool, read);
  }
  return names.size > 0 ? names : undefined;
}

const DISPATCH_PROOF_WORDS = 'the record could not establish tool entry for every checked call';

/** The clause for one reason: its calls named in the app's words when one declares them, else today's words. */
function reasonClause(
  reason: Exclude<AssessmentReason, 'argument-assumed'>,
  names: StandingNames | undefined,
): string {
  const time = names?.timeClauses?.get(reason);
  if (time) return time;
  if (reason === 'ungrounded-entity') {
    const entity = names?.details?.get(reason)?.ungroundedEntity;
    if (entity !== undefined) {
      const nearest =
        entity.nearestName === undefined
          ? ''
          : ` (closest visible name: ${inertCode(entity.nearestName)})`;
      return `${REASON_WORDS[reason]} ${inertCode(entity.name)}${nearest}`;
    }
  }
  if (reason === 'sources-conflict' && names?.submittedSourcesConflict)
    return 'two results sent to the model disagree';
  if (reason === 'unsupported-claim' && names?.executionClaimContradiction)
    return 'a claim about running code disagrees with the recorded evidence';
  if (reason === 'check-unreachable' && (names?.activityUnverified || names?.absenceUnverified)) {
    const causes = [];
    if (names.activityUnverified)
      causes.push('the recorded evidence does not verify the reported checks');
    if (names.absenceUnverified)
      causes.push('the recorded evidence does not establish that data was absent');
    return causes.join('; ');
  }
  if (reason === 'check-unreachable' && names?.executionClaimUnverified)
    return 'the recorded evidence could not verify whether code ran';
  const named = NAMED_REASON_WORDS[reason];
  const source = names?.sources.get(reason);
  const detail = names?.details?.get(reason);
  if (reason === 'result-dropped-from-window' && names?.windowDrops !== undefined)
    return windowDropClause(names.windowDrops);
  if (reason === 'source-not-consulted' && detail !== undefined)
    return sourceConsultationClause(detail.unusedTools, detail.unavailableTools);
  if (reason === 'check-unreachable' && (names?.legacyConflictGap || names?.libraryLimitsGap)) {
    const causes: string[] = [];
    if (names.legacyConflictGap)
      causes.push('the record holds a conflict whose readings it cannot place');
    if (names.libraryLimitsGap) causes.push(INCOMPLETE_LIMIT_WORDS);
    if (names.dispatchProofGap) causes.push(DISPATCH_PROOF_WORDS);
    if (names.answerValidationGap) causes.push(REASON_WORDS[reason]);
    return causes.join('; ');
  }
  if (reason === 'check-unreachable' && names?.dispatchProofGap) {
    return DISPATCH_PROOF_WORDS;
  }
  if (reason === 'value-contingent' && source?.kind === 'answer') {
    return 'a value in the answer came from a result the model had set aside';
  }
  if (names !== undefined && source !== undefined) {
    const counts = detail?.counts;
    if (reason === 'call-not-completed') {
      return withPrintedOutputCounts(
        callNotCompletedClause(
          source,
          names.displayNames,
          names.batchRefused ? 'a call was refused' : REASON_WORDS[reason],
          names.settledSiblings,
          names.evictedOutcomes,
        ),
        counts,
      );
    }
    if (reason === 'work-not-finished') {
      return withPrintedOutputCounts(
        unfinishedWorkClause(source, names.displayNames, REASON_WORDS[reason]),
        counts,
      );
    }
  }
  if (reason === 'step-skipped' && names?.skippedSteps !== undefined && names.skippedSteps > 1) {
    return `${names.skippedSteps} declared steps were skipped`;
  }
  if (named === undefined || names === undefined || source?.kind !== 'calls') {
    return REASON_WORDS[reason];
  }
  const words = names.details?.get(reason)?.toolSays;
  if (words !== undefined) {
    return declaredStandingClause(
      REASON_WORDS[reason],
      named,
      words,
      names.displayNames,
      names.omitDeclaredWhy,
    );
  }
  const who = namedCalls(source.calls, source.unnamed ?? 0, (tool) => names.displayNames.get(tool));
  return who === undefined ? REASON_WORDS[reason] : named(who);
}

/** The "not sure" clauses, in the fold's reason order — every assumed one, the rest capped. */
function reasonClauses(
  data: AnswerAssessmentData,
  assumed: readonly StandingAssumedValue[],
  rewritten: boolean,
  names: StandingNames | undefined,
): string[] {
  const clauses: string[] = [];
  let counted = 0;
  let folded = 0;
  for (const reason of data.reasons) {
    if (reason === 'argument-assumed') {
      // Never cut (see MAX_CLAUSES): the line owns the assumed sentence.
      clauses.push(...assumedClauses(assumed, names?.displayNames));
      // A before-tool rewrite with no declared origin fires the same reason and
      // names no row the block would print: said once, without a value.
      if (rewritten || assumed.length === 0) {
        clauses.push(
          'a before-tool rule set a value a call ran with and did not say where it came from',
        );
      }
      continue;
    }
    const details = names?.libraryLimits?.get(reason) ??
      names?.retrievalWarnings?.get(reason) ?? [reasonClause(reason, names)];
    const room = MAX_CLAUSES - counted;
    clauses.push(...details.slice(0, room));
    counted += Math.min(details.length, room);
    folded += Math.max(0, details.length - room);
  }
  if (folded > 0) clauses.push(`… and ${folded} more (in the run record)`);
  return clauses;
}

// LENS · appended-answer · persistent-history
// reads: the standing as data (`assessmentDataOf` over the one fold) and this turn's assumed values
//        (`arguments/serve/assumed.ts` · `assumedLinesFor`, the "Assumed" block's own rows)
// law: may omit, never deny; says what the record holds, never that the answer is true.
/**
 * The standing line for one answer — `''` never: every standing has words.
 *
 * `assumed` is this turn's assumed values (empty unless the inputs layer filed
 * `default` rows); `rewritten` says a before-tool middleware rewrote a ruled
 * argument without declaring where the value came from (the fold's other
 * `argument-assumed` witness). `names` lets a `not-sure` line name the calls a
 * reason rests on in the app's words — only calls whose tool declares a
 * `displayName`, the rest counted; never the registered name. The fold's source
 * also gives the distinction between a refused and a failed call.
 * Naming never changes the standing: the opening is read from `data` alone.
 *
 * @example
 * ```ts
 * standingLineOf(
 *   { assessment: 'unknown', standing: 'not-sure', reasons: ['argument-assumed'], checked: [] },
 *   [{ toolName: 'search_logs', argument: 'window', value: '2h', hidden: false }],
 *   false,
 * );
 * // 'Not sure — window = "2h" was assumed by search_logs\'s rule, not given by you.'
 *
 * standingLineOf(
 *   { assessment: 'unknown', standing: 'not-sure', reasons: ['declared-absent'], checked: [] },
 *   [],
 *   false,
 *   {
 *     sources: new Map([['declared-absent', { kind: 'calls', calls: [{ toolCallId: 'c1', toolName: 'load_attachment' }] }]]),
 *     displayNames: new Map([['load_attachment', 'loading the attached data']]),
 *   },
 * );
 * // 'Not sure — loading the attached data reported no matching results.'
 * ```
 */
export function standingLineOf(
  data: AnswerAssessmentData,
  assumed: readonly StandingAssumedValue[],
  rewritten: boolean,
  names?: StandingNames,
): string {
  const opening = STANDING_LINE_OPENINGS[data.standing];
  switch (data.standing) {
    case 'ask':
      return `${opening}the run stopped to ask a question before it could answer.`;
    case 'not-sure': {
      const warning = `${opening}${reasonClauses(data, assumed, rewritten, names).join('; ')}.`;
      return names?.timeScopeLine ? `${warning} ${names.timeScopeLine}` : warning;
    }
    case 'known':
      return `${opening}the app's answer checks passed this exact answer.`;
    case 'consistent': {
      const ran = data.checked.filter((c) => c.ran > 0).map((c) => CHECK_WORDS[c.check]);
      const names = [...new Set(ran)].join(' · ');
      return ran.length === 1
        ? `${opening}1 check ran and did not fire: ${names}. This is not a verification.`
        : `${opening}${ran.length} checks ran and none fired: ${names}. This is not a verification.`;
    }
    case 'not-assessed':
      return `${opening}no check applied to this answer.`;
  }
}

/** Exact line candidates for a saved answer, including the older wording
 * when its independent evidence could have produced that line on its own.
 */
export function recordedStandingLinesOf(
  data: AnswerAssessmentData,
  assumed: readonly StandingAssumedValue[],
  rewritten: boolean,
  names?: StandingNames,
): readonly string[] {
  if (names === undefined) return [standingLineOf(data, assumed, rewritten)];
  const versions = recordedStandingNameVariants(data.reasons, names);
  return [...new Set(versions.map((facts) => standingLineOf(data, assumed, rewritten, facts)))];
}
