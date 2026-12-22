/**
 * assessment/types — the answer's standing, as data.
 *
 * Pattern: plain types over one pure fold (`assess.ts` · `assessAnswer`).
 * Role:    core/ layer leaf. One public name leaves the `/observe` door —
 *          `AnswerAssessment`; its family (a reason, a witness, a check that
 *          ran) is reached by indexed access
 *          (`AnswerAssessment['reasons'][number]`), because every export is a
 *          page on the API site and the site's export-file budget has cost a
 *          release before (the answer account's precedent).
 *
 * WHICH WORD. In code, *standing* is the MODEL's word on one tool result
 * (`core/agent/findings/types.ts` · `Standing`). The whole answer's
 * known / not sure / ask is its ASSESSMENT — the value set of the
 * honest-answer design page (`assessment`: `known | unrefuted | unknown |
 * not-applicable`) — and `standing` on this type is the owner's rendering of
 * it (`known · consistent · not-sure · ask · not-assessed`), never a second
 * value set: it is derived from `assessment` and the reasons' class alone.
 */

import type { ContextErrorKind } from '../../../integrity/finding/types.js';
import type { HeldSpan } from '../../../semantics/coverage/periodRow.js';
import type { AnswerReviewRecord } from '../answerReview/types.js';

/** `.answerReview()`'s committed record — re-exported for the payload vocabulary. */
export type { AnswerReviewRecord };

/**
 * A leaf of the committed record a reason or a check rests on — an RFC 6901
 * pointer, the answer account's pointer shape (`answer-account/types.ts` ·
 * `RecordPointer`), so a lens resolves both the same way:
 *
 * - `state` — a leaf of a committed key of the run's `sharedState`
 *   (`coverageDeclared`, `findingsLedger`, `unsupportedValues`,
 *   `stoppedEarly`, `answerValidation`, and `pausedToolCallId` or
 *   `argumentAsk` for a pause);
 * - `history` — a leaf of one `history` message (a tool result, by index).
 *
 * Always a LEAF (a string, a number), never a whole row, so "show me" can show
 * the pointer without showing the row. Every witness is in a saved recording:
 * the fold reads nothing a recording does not carry.
 */
export type AssessmentPointer =
  | { readonly kind: 'state'; readonly key: string; readonly path: string }
  | {
      readonly kind: 'history';
      readonly index: number;
      readonly path: string;
      readonly toolCallId?: string;
    };

/**
 * Why the answer does not stand as "known" or "consistent" — a CLOSED union,
 * each member read from one committed row (`reasons.ts` · `REASONS` names the
 * row, the layer and the class). Readers skip a member they do not know: the
 * union grows as later honesty steps add rows (the coverage `kind` precedent).
 *
 * - `asked` — the turn ended in a pause still waiting for a person: a typed
 *   input (`requestInput`), a question (`askHuman` / `pauseHere`), a consent
 *   gate (a tool's `checkIn`, a middleware's `ask`) or a credential consent —
 *   read from the committed state the pause leaves (`pausedToolCallId`);
 * - `source-not-consulted` — this turn's record shows a declared source was
 *   offered or left out by a recorded tool selection, and the run attempted no eligible path to it;
 * - `declared-absent` — a tool declared that nothing matched: an `absent()`,
 *   or an empty rowset inside a declared `coverage()` boundary;
 * - `coverage-gap` — a tool declared ground it did not check or can never
 *   cover (`notChecked`, `cannotCover`) — on its coverage row, or, when the
 *   record holds no row for the call, in the result's own envelope;
 * - `empty-undeclared` — an empty rowset that said nothing about what it
 *   searched: silence recorded as silence;
 * - `call-not-completed` — a call of this turn recorded as refused, failed, or
 *   unexecuted in a settled batch. A later completion of the same tool with
 *   equal recorded arguments establishes only its own outcome;
 * - `result-cut`, `placed-unread`, `times-without-zone` — this turn's recorded result
 *   lost characters, stayed behind an unread reference, or included times with no zone;
 * - `result-dropped-from-window` — a delivered tool result of this turn was
 *   removed from the model's conversation window before the answer;
 * - `work-not-finished` — an admitted tool result of this turn recorded partial or
 *   pending work for its own call occurrence;
 * - `sources-conflict` — two readings the model stood on disagree (a
 *   `ConflictRow` naming a call of this turn, or stamped with this turn while
 *   the record does not place every reading in an earlier turn — a reading it
 *   cannot place counts in the source's `unnamed`);
 * - `value-unsupported` — names or numbers in the answer appear in no tool
 *   result (`unsupportedValues`);
 * - `value-survived-revision` — the same, after the one revision the gate
 *   asked for;
 * - `stopped-early` — a limit cut the turn short (`stoppedEarly`);
 * - `answer-output-limit` — the delivered response stopped at the model's output limit;
 * - `step-skipped` — a committed witness shows the procedure advanced past a declared step;
 * - `answer-check-failed` — the app's answer checks (`.answerValidation()`)
 *   failed this answer;
 * - `check-unreachable` — an armed check could not reach a verdict (the
 *   answer checks reported `unverified`, or a `failed` report also counts
 *   `unreachable` checks or names a `reason`). Tool entry may be unproved,
 *   or a legacy conflict of this turn may have readings the record cannot place;
 * - `argument-assumed` — a call of this turn ran on a value a tool's rule
 *   assumed (an `argument` row with `source: 'default'` — the library filled
 *   the declared default, or the model sent that same default), or a
 *   before-tool middleware rewrote a ruled argument without declaring where
 *   the value came from (honesty layer 2);
 * - `argument-unverified` — a call of this turn ran on a value of a ruled
 *   argument the record does not trace to the person, a result or the app
 *   (an `argument` row with `source: 'model'`), or a declared source that
 *   failed its check (honesty layer 2);
 * - `argument-asked` — the turn ended waiting on the inputs layer's own ask:
 *   a batch left `ask`-ruled arguments out (or, under declared sources, sent
 *   values the checks did not trace), the library asked the person for them
 *   before anything ran, and no answer has come yet (the batch ask's working
 *   state, `argumentAsk`, still has a question out; the `asked` rows name
 *   which values). Nothing in that batch has run (honesty layer 2);
 * - `argument-read` — a call of this turn ran on a value the model READ into
 *   the person's words: the quote it declared is in their messages, the value
 *   is not in it (an `argument` row with `source: 'said'` and `reading`;
 *   honesty layer 2, declared sources);
 * - `value-contingent` — a call of this turn ran on a value taken from a
 *   result the model itself had set aside (`open`, `noise`, `ruled-out`): an
 *   `argument` row with `source: 'result'` and `setAside`, or a
 *   `ContingentRow` of this turn (honesty layer 2);
 * - `period-not-held` — a result declared the period its read covered, and
 *   the store holds NONE of what the read asked for (a `period` row with
 *   verdict `not-held` — the results layer, honesty layer 3): "the data ends
 *   at 02:00; the hour asked about is after it";
 * - `period-partly-held` — the store holds only part of it (`partly-held`);
 * - `period-unknown` — the tool said it cannot vouch for what its store holds
 *   (`held: 'unknown'` → `unknown`), even on a non-empty result: an answer
 *   built over a period the store may not hold rests on less than it says
 *   (adopted Q33 — a bench cell decides whether it stays);
 * - `period-undeclared` — the tool declares a period argument (a
 *   `ToolPeriod`) and this result said nothing about what its read covered:
 *   declared silence, recorded as silence (`undeclared`).
 * - `period-differs-from-asked` — what a call read is not the range it
 *   asked for: narrower (`missing`), wider (`extra` — "not sure" by default,
 *   TQ8), or shifted (both); or, for a window the model chose, not the
 *   person's window (a `period` row of this turn with `differs`; the time
 *   layer, step T8);
 * - `period-beyond-retention` — the window a call asked for was wholly older
 *   than the tool declares its source keeps (a `period` row of this turn
 *   with `beyondRetention`; the time layer, step T8);
 * - `derived-from-reading` — the answer states a time value no tool result
 *   carried that the library itself spelled from a reading of the person's
 *   words this turn — an implied year, an offset, the end-of-grain minute, a
 *   value of the served time line (a `time-derived` row of this turn; the
 *   time layer, step T7). Not invented and not the person's: folded like
 *   `argument-assumed`;
 * - `steps-unfinished` — the answer came before the active skill's declared
 *   steps finished: the one teaching nudge was already spent, or a limit
 *   forced the answer (a `steps-unfinished` witness row of this turn, filed
 *   while the answer layer is armed — honesty layer 4).
 * - `script-unmatched` — a fenced block the answer showed matches no program
 *   a call of this turn submitted to a declared code-running tool (a
 *   `script-shown` witness row of this turn with `label: 'unmatched'`, filed
 *   under `.namesAndNumbersFromEvidence({ code: 'match' })` while the answer
 *   layer is armed). Its own reason, apart from an unsupported value: a
 *   script can fail to match while every number in the answer is in a result.
 * - `invariant-violation`, `unsupported-argument`, `column-type-mismatch`,
 *   `missing-column`, `unsupported-claim` — a Context Integrity check filed
 *   that finding this turn (an `integrity-finding` row, filed while the answer
 *   layer is armed; `integrityReasons.ts` is the table, and the kinds it marks
 *   as notes reach `notes` instead);
 * - `claim-unsettled` — a `.claims()` comparison never happened: the answer
 *   states a field whose fact no tool settled, or no value could be read from
 *   the answer at all (a `claim-unsettled` row). An agreeing field fires nothing
 *   and supports nothing.
 */
export type AssessmentReason =
  | 'asked'
  | 'argument-asked'
  | 'source-not-consulted'
  | 'argument-assumed'
  | 'argument-unverified'
  | 'argument-read'
  | 'value-contingent'
  | 'declared-absent'
  | 'coverage-gap'
  | 'empty-undeclared'
  | 'call-not-completed'
  | 'result-withheld'
  | 'result-cut'
  | 'placed-unread'
  | 'times-without-zone'
  | 'result-dropped-from-window'
  | 'memory-retrieval-timeout'
  | 'memory-retrieval-excluded'
  | 'work-not-finished'
  | 'period-not-held'
  | 'period-partly-held'
  | 'period-unknown'
  | 'period-undeclared'
  | 'period-differs-from-asked'
  | 'period-beyond-retention'
  | 'sources-conflict'
  | 'value-unsupported'
  | 'value-survived-revision'
  | 'derived-from-reading'
  | 'script-unmatched'
  | 'stopped-early'
  | 'answer-output-limit'
  | 'steps-unfinished'
  | 'step-skipped'
  | 'negative-prose-unverified'
  | 'invariant-violation'
  | 'unsupported-argument'
  | 'column-type-mismatch'
  | 'missing-column'
  | 'ungrounded-entity'
  | 'unsupported-claim'
  | 'claim-unsettled'
  | 'claim-exceeds-search'
  | 'declaration-overclaimed'
  | 'answer-check-failed'
  | 'check-unreachable';

/**
 * A check whose verdict this turn's committed record holds — what actually ran,
 * printed as it is, never a fixed list. `of` is how many subjects the check
 * applied to on the record, `ran` how many it reached a verdict on.
 *
 * - `tool-coverage` — the calls of this turn that declared what they covered
 *   (a coverage row), of the calls of this turn;
 * - `result-shape` — the results of this turn whose shape could be read (the
 *   one emptiness reader did not say `unknown`), of the results in the turn's
 *   history;
 * - `names-and-numbers` — the evidence gate's verdict, when it is committed:
 *   a flagged verdict (`unsupportedValues`) on every armed gate, and — while
 *   the answer layer is armed (honesty layer 4) — its clean pass too (a
 *   `grounded` witness row of this turn). A clean pass is a membership pass:
 *   it counts as a check that ran, never as support;
 * - `answer-checks` — the app's answer checks (`answerValidation`);
 * - `argument-rules` — the ruled arguments of this turn's calls that the
 *   inputs layer filed a verdict on (honesty layer 2), of the same — every
 *   `argument` row IS a verdict; present only when the layer filed one;
 * - `argument-sources` — of the argument rows of this turn the declared-sources
 *   check judged (a row that carries `claimed`: `.findings({ argumentSources:
 *   true })`), the ones it reached a verdict on (every one but `uncheckable`);
 *   present only when the arm filed one. A pass here never supports "known".
 * - `result-period` — this turn's calls the results layer filed a period
 *   verdict on (honesty layer 3), of the same — every `period` row IS a
 *   verdict, `covered` included; present only when the layer filed one.
 * - `script-match` — the fenced blocks of this turn's answer the script match
 *   read (`of`), and the ones it reached a verdict on (`ran` — matched or
 *   missed: every block reaches one); present only when the answer showed a
 *   block under `code: 'match'`. A matched block supports nothing.
 */
export type AssessmentCheck =
  | 'argument-rules'
  | 'argument-sources'
  | 'result-period'
  | 'tool-coverage'
  | 'result-shape'
  | 'names-and-numbers'
  | 'script-match'
  | 'answer-checks';

/** The honesty layer a reason or a check belongs to: 1 choose · 2 inputs · 3 results · 4 answer. */
export type HonestyLayer = 1 | 2 | 3 | 4;

/** Bounded words from a tool declaration that the run may serve. */
export interface AssessmentToolWords {
  readonly entries: readonly {
    readonly kind: 'notChecked' | 'cannotCover' | 'tryInstead';
    readonly text: string;
    /** The admitted explanation for an unchecked or uncovered item. */
    readonly why?: string;
    /** Registered identity of the declaring tool, when retained. */
    readonly toolName?: string;
  }[];
  readonly omitted: number;
}

/** Additional facts behind a reason, when the record holds them. */
export interface AssessmentReasonDetail {
  /** The one engine category represented by the classified failures for this reason. */
  readonly category?: import('footprintjs').AttemptCategory;
  readonly toolSays?: AssessmentToolWords;
  /** The requested column missing from the complete visible schema of its citation. */
  readonly ungroundedEntity?: { readonly name: string; readonly nearestName?: string };
  /** App-declared display names of visible tools offered for an unchecked source. */
  readonly unusedTools?: readonly string[];
  /** Display names of declared holders left out of an accepted request. */
  readonly unavailableTools?: readonly string[];
  /** A kept count with its unit, or a missing count out of a known whole. */
  readonly counts?:
    | { readonly kept: number; readonly total?: number; readonly unit: string }
    | { readonly missing: number; readonly of: number };
  /** The requested and held spans when the source retained both. */
  readonly period?: {
    readonly asked: HeldSpan['queried'];
    readonly held: HeldSpan['held'];
  };
}

/**
 * What a reason rests on — names and ids only, never a value or an argument.
 * The KIND is declared once per reason (`reasons.ts` · `REASONS`), never
 * inferred per run; the calls are read off the rows the reason's witnesses
 * point at (`sources.ts` · `reasonSourceOf`) — a projection of what is
 * recorded, never a guess at which claim leans on which call:
 *
 * - `calls` — specific tool calls: the calls those rows name, each once, in
 *   witness order (`{ toolCallId, toolName }` — the record's own ids and the
 *   tool's registered name). `unnamed` counts the calls the rows rest on that
 *   the record does not name in full (no call id, or no tool name for it),
 *   present only when there is one — so a `calls` reason with an empty list
 *   still says it rests on calls, and an empty list never stands for "the
 *   run"; `unplaced` points to evidence rows without a definite call.
 *   Those rows establish no additional count of calls;
 * - `answer` — the answer itself: a value in it no evidence carried, a claim
 *   in it, a check on its bytes;
 * - `run` — the run as a whole: it paused for a person, a limit stopped it,
 *   it skipped declared steps, a check could not reach a verdict.
 *
 * Naming a source never changes the standing, and never says the rest of the
 * answer is unaffected: which claim depends on which call is not on the
 * record.
 */
export type AssessmentReasonSource =
  | {
      readonly kind: 'calls';
      readonly calls: readonly {
        readonly toolCallId: string;
        readonly toolName: string;
        /** The recorded outcome for a call behind `call-not-completed`. */
        readonly outcome?: 'refused' | 'failed';
        readonly declaredFailure?: import('../../../provider-contract/toolResultRecord.js').DeclaredToolFailureRecord;
        /** The engine's classification of a tool exception. Never its message. */
        readonly category?: import('footprintjs').AttemptCategory;
        /** The committed unfinished status behind work-not-finished. */
        readonly reportedStatus?: 'partial' | 'pending';
      }[];
      readonly unnamed?: number;
      readonly unplaced?: readonly AssessmentPointer[];
    }
  | { readonly kind: 'answer' }
  | { readonly kind: 'run' };

/**
 * One answer's assessment, folded from its committed record.
 *
 * `assessment` (the value) — precedence: a reason fired → `unknown`; else a
 * supporting comparison → `known`; else all values compared → `unrefuted`; else
 * `not-applicable`. Never `known` from silence: only a TIE check supports it
 * (in this version, a passed enforce `.answerValidation()` report for these
 * bytes), and a membership pass never does.
 */
export interface AnswerAssessment {
  /** Version of this assessment. Missing on labels saved under the first rule. */
  readonly ruleVersion?: 1 | 2;
  /** Every value in the draft had a comparison. Independent of how many checks ran. */
  readonly compared?: true;
  /** The comparison record reached its limit before covering the full draft. */
  readonly comparisonsTruncated?: true;
  /** Original recorded decision if a different rule or verdict is read back. */
  readonly original?: Pick<AnswerAssessment, 'standing' | 'assessment' | 'ruleVersion'>;
  /** Field changes from the saved answer-validation report. An absent
   * comparison is unknown. Parser changes do not establish a standing. */
  readonly parserHistory?: import('../../../answer-validation/types.js').AnswerValidationReport['parserHistory'];
  readonly assessment: 'known' | 'unrefuted' | 'unknown' | 'not-applicable';
  /**
   * The owner's words for it, as data: `known`; `consistent` (all values compared, none
   * fired — never "known", never "verified"); `ask` (a reason of the ask
   * class fired); `not-sure` (any other reason); `not-assessed` (incomplete comparison). Ask > not sure > known > consistent > not
   * assessed.
   */
  readonly standing: 'known' | 'consistent' | 'not-sure' | 'ask' | 'not-assessed';
  /** Every reason that fired, in `REASONS` order, each with the rows it rests on. */
  readonly reasons: readonly {
    readonly reason: AssessmentReason;
    /** The honesty layer; absent for a reason that belongs to every layer (`asked`, `check-unreachable`). */
    readonly layer?: HonestyLayer;
    readonly witness: readonly AssessmentPointer[];
    /** What it rests on — specific calls, the answer, or the run (see {@link AssessmentReasonSource}). */
    readonly source: AssessmentReasonSource;
    /** Closed failure categories and bounded, admitted tool declarations. */
    readonly detail?: AssessmentReasonDetail;
  }[];
  /** The row `known` stands on — present only when one does. */
  readonly support?: {
    readonly kind: 'answer-validation';
    /** The report's `candidateDigest`: the exact bytes the passed checks judged. */
    readonly reportDigest: string;
    /** Positive field comparisons only. Absence says nothing about request coverage. */
    readonly scope?: import('../../../answer-validation/scope/read.js').KnownScope;
  };
  /** What actually ran this turn, printed verbatim — never a fixed list. */
  readonly checked: readonly {
    readonly layer: HonestyLayer;
    readonly check: AssessmentCheck;
    readonly ran: number;
    readonly of: number;
    /** The rows behind `ran`. */
    readonly witness: readonly AssessmentPointer[];
  }[];
  /** Public, span-level citation findings. A supported span cannot establish overall standing. */
  readonly citations?: import('../citations/accepted.js').AnswerCitationRecord;
  /** Retained interval decisions in draft order. Only the final one affects this standing. */
  readonly timeScope?: readonly import('../../../time/claim.js').TimeClaimDecision[];
  /**
   * Where the turn this fold read begins: `person` — after the last message a
   * person said (`lib/saidByPerson.ts` · `isSaidByPerson`), the one owner of
   * "a person said it"; `whole-history` — no such message is on the record,
   * so every result in `history` was read (it may over-report; it never hides).
   */
  readonly turnFrom: 'person' | 'whole-history';
  /**
   * The state keys the fold needed and the record keeps out — a redaction
   * policy (an agent's `redact`) left its placeholder where each value was.
   * Present only then, and then the fold did not run: `standing` reads
   * `not-assessed`, never a verdict computed over values the record does not
   * hold (`assess.ts` · `assessAnswer`).
   */
  readonly keptOut?: readonly string[];
  /**
   * Advisory findings on this turn's record, by kind: a place to look, not a
   * problem found about this answer. They never change the standing and never
   * count as a check that ran (`integrityReasons.ts`). Present only when one
   * was filed.
   */
  readonly notes?: readonly {
    readonly finding: ContextErrorKind;
    readonly witness: readonly AssessmentPointer[];
  }[];
  /**
   * `.answerReview()`'s record for this turn (`AgentState.answerReview`):
   * the mode, whether it re-asked, why not, and how many facts and readings
   * it showed — names and counts only. Present ONLY when the agent armed the
   * review; then `mode: 'off'` means the run chose off. An agent that never
   * armed it serves the bytes it always did.
   */
  readonly review?: AnswerReviewRecord;
}

/**
 * The committed record the fold reads — a recording (`recordRun`), a snapshot
 * (`agent.getLastSnapshot()`), or a paused run's checkpoint.
 */
export interface AssessmentRecord {
  /** The run's snapshot — `recording.snapshot`, `agent.getLastSnapshot()`. Its `sharedState` is read. */
  readonly snapshot?: unknown;
  /** Earlier recordings can use a scoped tool-end as proof of tool entry. */
  readonly events?: unknown;
  /**
   * A paused run's checkpoint (`RunnerPauseOutcome.checkpoint`) — for a host
   * that kept only that: its `sharedState` is read when no snapshot is given.
   * Never needed to read the pause itself: the pause is in the committed state
   * (`pausedToolCallId`), which the snapshot, the checkpoint and a saved
   * recording all carry, so the fold says `ask` with or without it.
   */
  readonly checkpoint?: unknown;
}

/**
 * What the APP declares when the fold runs — not on the record. Any
 * `AnswerAccountDeclarations` (the answer account's object, exported on the
 * observe door) is accepted as it is; the fold reads only
 * `tools[name].rowsAt`, where an OBJECT-shaped result keeps its rows.
 */
export interface AssessmentDeclarations {
  readonly tools?: Readonly<Record<string, { readonly rowsAt?: string }>>;
}
