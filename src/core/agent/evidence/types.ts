/**
 * types — the public vocabulary of `.namesAndNumbersFromEvidence()`.
 *
 * Pattern: one options interface the builder validates once into a resolved
 *          config the chart carries (the `ResolvedOutputEnforcement` shape).
 * Role:    core/ layer. Nothing here runs; it is the contract.
 * Emits:   N/A.
 */

import type { AnswerGroundingReading } from '../../../integrity/prior-turn-evidence/check.js';
import type { ScriptsVerdict } from '../scripts/types.js';

/**
 * How hard the check pushes back. **Same three words as the skill-graph
 * routing dial, deliberately** — one posture vocabulary across the library —
 * but a SEPARATE option, because routing authority and evidence discipline are
 * different decisions and an app may legitimately want strict routing with
 * loose evidence (or the reverse).
 *
 *   • `'assist'` — **the default.** Record and flag. The answer goes out
 *     exactly as the model wrote it; nothing loops, nothing is withheld. Pure
 *     observability: you learn how often it happens before you decide to act.
 *   • `'guard'` — in-loop correction. The unsupported values are named back to
 *     the model, it gets ONE more turn, and if they survive that turn the
 *     answer ships flagged. This is the posture that makes a small model
 *     behave like a bigger one, and it is the recommended setting for weaker
 *     models.
 *   • `'rails'` — `'guard'` plus a refusal: if the values survive the one
 *     revision, `run()` raises instead of returning the answer.
 */
export type EvidencePosture = 'assist' | 'guard' | 'rails';

/**
 * A domain's own identifier shape.
 *
 * The default extractor guesses conservatively from punctuation and digits (see
 * `extract.ts`). It cannot know that `SHPMAXDLVAP001-FA0` is an array alias or
 * that `ORD-4471` is an order number, and it deliberately does NOT flag things
 * that look like prose. Declaring a shape says "in MY domain, a token that
 * looks like this is data" — the declared set composes WITH the default rules
 * rather than replacing them.
 *
 * The pattern is matched against a whole token, so `^` / `$` are unnecessary
 * (harmless if present). `g` / `y` flags are stripped at resolve time — a
 * stateful regex reused across tokens skips matches.
 */
export interface EvidenceShape {
  /** Short name. Appears on the flagged value so a reader knows which rule
   *  caught it. Must be unique within one agent. */
  readonly name: string;
  /** The pattern. Matched against a whole normalized token. */
  readonly match: RegExp;
}

/** Typed, detached context for the ONE internal evidence-recovery request.
 * This is a token-grounding finding, not a semantic truth judgement. */
export interface EvidenceRecoveryContext {
  readonly kind: 'evidence';
  readonly attempt: 1;
  readonly iteration: number;
  /** The authoritative input to this run, not an internally authored turn. */
  readonly originalRequest: string;
  readonly rejectedDraft: string;
  readonly unsupported: readonly UnsupportedValue[];
  readonly stagedRefs?: readonly { readonly ref: string; readonly kind: string }[];
  readonly spenderTools?: readonly string[];
}

/** Additional recovery guidance. Synchronous; undefined adds no guidance. */
export type EvidenceRecoveryInstruction =
  | string
  | ((context: EvidenceRecoveryContext) => string | undefined);

/** The committed request-only carrier. @internal */
export interface PendingEvidenceRecovery {
  /**
   * Which judge wrote the carrier. Absent → `'evidence-recovery'` (the
   * evidence recheck and the negative-claims recheck, byte-identical to every
   * earlier release); `'answer-review'` → `.answerReview()`'s carrier
   * (`answerReview/carrier.ts`). The served piece's `source` says the same.
   */
  readonly kind?: 'evidence-recovery' | 'answer-review';
  readonly instruction: string;
  readonly iteration: number;
  /**
   * Under the figures dial: the library's CONCLUSION about the flagged
   * numbers, served as the LAST line of the revision request (request-only,
   * never history) — at the decision point, where recency cannot bury it
   * (`figures.ts` · `figuresConclusionLine`, composed by Route). Absent → no late line.
   */
  readonly conclusion?: string;
}

/** Options for `.namesAndNumbersFromEvidence()`. */
export interface NamesAndNumbersOptions {
  /** Compare an answer interval with a trusted request and a single tool's read,
   * retention and optional sample coverage. Requires the answer layer. Unknown
   * scope is flagged. Guard and rails share one tools-off correction for a
   * contradiction with the value check. Typed answers keep scope as metadata. */
  readonly timeClaim?: import('../../../time/claim.js').TimeClaimOptions;
  /** Default `'assist'` — record and flag, without a correction call. */
  readonly posture?: EvidencePosture;
  /** Extra identifier shapes for this domain. Composes with the defaults. */
  readonly shapes?: readonly EvidenceShape[];
  /**
   * Values (or patterns) that are never flagged, whatever the extractor
   * thinks. A literal string is compared after normalisation; a RegExp is
   * matched against a whole token.
   *
   * Values the USER supplied are already exempt without declaring anything —
   * this is for the rest: a build number your prompt does not carry, a
   * constant your app knows is safe.
   */
  readonly exempt?: readonly (string | RegExp)[];
  /**
   * How many digits a BARE number needs before it is treated as data rather
   * than prose. Default `4`.
   *
   * `3 issues`, `24 hours`, `47 flaps` and `892 CRC errors` are ordinary
   * English and must never trip the gate; `41,200` is a reading off a screen.
   * Four digits is where that line sits in the material we measured. Lower it
   * only if your domain's numbers are genuinely small and you accept the false
   * positives that follow.
   */
  readonly minDigits?: number;
  /**
   * The staged-refs nudge. Default `false` — off, byte-identical.
   *
   * When an iteration's context carries tool results staged by reference
   * (`artifacts.placement` tickets) AND a tool the model can currently call
   * declares `wants` over one of their kinds, the library appends ONE short
   * line at the END of that request naming the refs and the spender tool:
   * derived numbers come from the tool, not from mental arithmetic. Composed
   * entirely from declarations (`Tool.resultKind` / `Tool.wants`) — no app
   * prose — and placed late because the measured failure was recency: the
   * app's own "use the compute tool" instruction sat at the top of the
   * context while the numbers sat at the bottom, and the model summed them
   * in its head. The line is request-only (never history) and recomposed per
   * iteration, so it exists exactly while both conditions hold. Each firing
   * lands as `agentfootprint.agent.grounding_nudged`.
   *
   * Advisory — the postures above stay the guarantee. An agent with no
   * artifact placement or no `wants`-declaring tool arms nothing and keeps
   * byte-identical requests.
   */
  readonly nudge?: boolean;
  /**
   * The figures dial. Default `false` — off, byte-identical.
   *
   * A FIGURE is a number wearing a unit of measure: `53.2%`, `6.3 TB`,
   * `24.8TB`, `120 ms`, `41,200 IOPS` (`figures.ts` · `FIGURE_UNITS`). Under
   * `minDigits` such a number is prose to the default extractor — so an
   * invented "53.2% used, 6.3 TB free" passed as clean. With the dial on, a
   * figure is data whatever its digit count, and every NUMBER the results do
   * not carry (a figure, or a bare number at or over `minDigits`) is asked one
   * more question before it is flagged: is it a declared derivation of the
   * numbers they do carry — a rounding, a column sum, a like-unit ratio or
   * difference of column sums, a complement of a percentage, or a 1000/1024
   * unit conversion (`figures.ts` · `explainFigure`)? One that is lands in
   * `EvidenceVerdict.computed`, named with its derivation; one that is not is
   * `unsupported` like any invented value, and the sentences say it matched
   * no value AND no derivation.
   *
   * Whole numbers under `minDigits` with no unit ("3 issues", "24 hours")
   * stay prose. See `figures.ts` for the derivation set and its bounds.
   */
  readonly figures?: boolean;
  /**
   * Opt-in precision-bounded rounding for plain decimals. Default false.
   * Plain decimals become checked data even below minDigits. An exact result
   * wins; otherwise only one carried number may round at the written precision.
   * Whole numbers, identifiers, sums, ratios and unit conversions gain no new
   * acceptance. Numeric derivations use `computed` with `rounded` and `from`.
   */
  readonly decimalRounding?: boolean;
  /** Extra guidance after an evidence check requests revision. At most 4000
   * UTF-16 code units; callbacks receive a frozen context and must return
   * synchronously. Invalid output or a thrown callback fails the run.
   * The library's internal framing and validation remain in force. The text
   * is request-only and never becomes evidence, user history or an exemption. */
  readonly recoveryInstruction?: EvidenceRecoveryInstruction;
  /**
   * How a fenced code block in a PROSE answer is read. Default `'check'` —
   * today's behaviour, byte for byte: the whole answer is prose.
   *
   * `'match'` — each fenced block (```` ``` ```` or `~~~`, at column 0, closed)
   * is compared, byte for byte after removing only the Markdown wrapper,
   * against the programs this TURN's calls of a declared code-running tool
   * (`Tool.script`, which `codeRunnerTool` declares) submitted to the tool. A
   * block that matches one is script content: it yields no value to ground
   * and is labelled with that call's recorded outcome (`completed, exit 0`,
   * `outcome unknown`, …). A block that matches none stays prose, checked as
   * today, and is labelled `unmatched`. Code is never evidence: a value in the
   * prose that also sits in the script still needs a tool result.
   *
   * Inline spans, unclosed fences and indented code are prose. A typed answer
   * is not scanned. There is no `'skip'`: exempting every fence would be an
   * exemption by formatting. See `core/agent/scripts/README.md`.
   */
  readonly code?: 'check' | 'match';
}

/**
 * One value a tool result DID carry (9.110.0): the candidate as normalized
 * and the exact spellings it was looked up under (`extract.ts ·
 * candidateForms` — the value's forms plus its glued-unit token's), so a
 * later reader asks the corpus the same question the gate asked.
 */
export interface GroundedValue {
  readonly value: string;
  readonly forms: readonly string[];
}

/** The closed set of derivations the figures dial reconstructs (`figures.ts`). */
export type FigureDerivation =
  | 'rounded'
  | 'unit-scale'
  | 'column-sum'
  | 'column-ratio'
  | 'column-difference'
  | 'complement';

/**
 * A number no tool result carried that IS a declared derivation of the
 * numbers they do carry (figures, or opt-in plain decimal rounding). Not invented and not read: the
 * model computed it, and the library reconstructed how. `from` names the
 * operands in the result's own keys (`sum of rows[].usable_tb`).
 */
export interface ComputedFigure {
  readonly value: string;
  readonly shape: string;
  readonly derivation: FigureDerivation;
  readonly from: string;
}

/** One value in the answer that no tool result carried. */
export interface UnsupportedValue {
  /** The value as it appeared in the answer, normalized and truncated. */
  readonly value: string;
  /** Which rule made it a candidate: `'identifier'`, `'number'`, or the name
   *  of a declared {@link EvidenceShape}. */
  readonly shape: string;
  /**
   * Under `code: 'match'` only: `'code'` when every occurrence of the value is
   * inside a fenced block that matched no submission (checked as prose all the
   * same), `'prose'` otherwise. Absent under `'check'`.
   */
  readonly region?: 'prose' | 'code';
}

/**
 * What the builder resolved once and the chart carries for the whole run.
 *
 * Regexes live here rather than in scope for the reason a parser does: scope
 * values must survive `structuredClone`, and a RegExp does not survive it
 * usefully.
 *
 * @internal
 */
export interface ResolvedEvidenceGate {
  readonly timeClaim?: import('../../../time/claim.js').TimeClaimOptions;
  readonly posture: EvidencePosture;
  /** Declared shapes, with `g`/`y` stripped and anchored to a whole token. */
  readonly shapes: readonly EvidenceShape[];
  /** Declared exemptions, normalized (strings) / anchored (patterns). */
  readonly exemptValues: ReadonlySet<string>;
  readonly exemptPatterns: readonly RegExp[];
  readonly minDigits: number;
  /** The staged-refs nudge dial. `false` is today's bytes. */
  readonly nudge: boolean;
  /** The figures dial (`figures.ts`). `false` is today's verdict. */
  readonly figures: boolean;
  /** Present only when true: an absent dial preserves resolved default bytes. */
  readonly decimalRounding?: true;
  readonly recoveryInstruction?: EvidenceRecoveryInstruction;
  /** Present only for `code: 'match'`: an absent field is `'check'`, byte for byte. */
  readonly code?: 'match';
  /**
   * Set by the agent, never by `resolveEvidenceGate`: a posture that can
   * revise under an ENFORCING answer validation. The revision and every later
   * call of the run are then served no tools and dispatch none
   * (`AgentState.toolsOffAfterRevision`). One fact, read by the recheck
   * stage, request assembly, Route, the inputs layer and seed — each reads the
   * state key only under it, so an unarmed agent reads nothing new.
   */
  readonly toolsOffAfterRevision?: true;
  /**
   * Set by the agent under the `listed` skill context only: each skill's
   * registered body, by id. A `read_skill` result that IS a body is the app's
   * own text, so the gate's two moments read it through
   * `skillContext/honestyView.ts` · `honestyHistory`: as the confirmation it is
   * under `declared`, with the body exempt as a system-prompt body is.
   */
  readonly skillBodies?: ReadonlyMap<string, string>;
}

/** The gate's verdict on one answer. */
export interface EvidenceVerdict {
  /** Values that no tool result carried. Empty means the answer is clean. */
  readonly unsupported: readonly UnsupportedValue[];
  /** How many distinct values the extractor had to ground. */
  readonly candidates: number;
  /**
   * How many of those candidates the gate actually LOOKED UP in the tool
   * results — `grounded.length + unsupported.length` (+ `derived.length`
   * under `.time()`), before any slice.
   * `candidates` also counts EXEMPT values (the person's message, the
   * conversation, the app's own instructions — skipped before any lookup),
   * so `candidates - lookedUp` is how many the run never had to look up. A
   * report that said "looked up `candidates` values" would overclaim.
   */
  readonly lookedUp: number;
  /**
   * The values a tool result DID carry (9.110.0) — every candidate the
   * corpus holds, normalized, in first-appearance order, exempt values left
   * out (a value the person or the app supplied was never something the run
   * had to look up). `unsupported` names the candidates that came from
   * nowhere; this names the rest, each with the spellings it was looked up
   * under, so the contingent check (`findings/contingent.ts`) can ask, of
   * each one, whether every result that carried it was one the model itself
   * declared open, noise or ruled-out. Computed by the same loop, always;
   * read only under `.findings()`.
   */
  readonly grounded: readonly GroundedValue[];
  /**
   * Under `.time()` (step T7): the values no tool result carried that the
   * library itself spelled from a time reading of this turn — an implied
   * year, an offset, the end-of-grain minute, the served time line
   * (`time/forms.ts` · `timeFormsOf`'s `derived` list). Never
   * `unsupported` (the library produced them) and never the person's: the
   * answer's standing reads them as `derived-from-reading`, "not sure" at
   * most. Absent when the gate was not handed the list.
   */
  readonly derived?: readonly UnsupportedValue[];
  /**
   * Under the figures or decimal-rounding dial: numbers no tool result carried
   * that are a declared derivation of the numbers they did carry (`figures.ts` ·
   * `explainFigure`), each with its derivation. Never `unsupported`; counted
   * in `lookedUp`. Absent when both numeric dials are off.
   */
  readonly computed?: readonly ComputedFigure[];
  /**
   * True when the evidence index hit its ceiling and is INCOMPLETE.
   *
   * A partial index can call a grounded value fabricated, so the gate refuses
   * to act on one: it records the verdict and behaves as `'assist'` whatever
   * the posture says. An accusation from a half-read corpus is worse than no
   * accusation.
   */
  readonly evidenceTruncated: boolean;
  /**
   * The answer's words and numbers past the reading ceiling
   * (`extract.ts` · `MAX_ANSWER_TOKENS`, 20,000): never classified, never
   * looked up. ABSENT when the whole answer was read. A clean verdict that
   * carries it cleared only the part it read — answer validation's
   * `'names-and-numbers'` row is `unreachable` on it.
   */
  readonly unread?: number;
  /**
   * WHEN the answer's grounded values were read (9.83.0) — the same pass,
   * one time axis.
   *
   * Always computed, because it is three counters over a loop that was
   * already running. It is only READ when the operator armed
   * `AgentOptions.noticePriorTurnEvidence`, which is what turns it into a
   * `prior-turn-evidence` finding; nothing else in the gate consults it and
   * no posture changes because of it.
   */
  readonly grounding: AnswerGroundingReading;
  /**
   * Under `code: 'match'` on a prose answer: the verdict on each fenced block
   * (matched → its call's label, or `unmatched` with a reason), the script
   * rows of earlier turns counted, and blocks past the cap counted. Never the
   * code. Absent under `'check'` and on a typed answer.
   */
  readonly scripts?: ScriptsVerdict;
}
