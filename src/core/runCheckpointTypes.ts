import type { PlacedTicket } from './agent/placedTickets.js';
import type { MemoryIdentity } from '../memory/identity/types.js';
import type { LLMMessage } from '../provider-contract/types.js';
import type { FoldedSpan } from './agent/window/types.js';
import type { FindingsLedger } from './agent/findings/types.js';
import type { ClaimVerificationState } from './agent/findings/verificationState.js';
import type { NegativeCheckpoint } from './agent/negativeClaims/checkpoint.js';
import type { StoredCitationSource } from './agent/citations/capture.js';
import type { SourceEvidenceIndex } from '../artifacts/sourceEvidence/types.js';

/** Current conversation checkpoint format and native-pause provenance floor. @internal */
export const AGENT_CHECKPOINT_VERSION = 2;

/** Internal repair state kept separately from the human conversation.
 * Restored only when retrying the same failed request, never on a new turn. */
export interface EvidenceRecoveryCheckpoint {
  readonly revisionSpent: true;
  /** Bounded private lexical flags for the current request's findings view.
   * Never a new recovery instruction or a source of evidence. */
  readonly findingsReview?: {
    readonly binding: string;
    readonly candidates: number;
    readonly lookedUp: number;
    readonly values: readonly { readonly value: string; readonly shape: string }[];
  };
  /** Present only when the request carrying this instruction did not complete. */
  readonly pending?: {
    readonly instruction: string;
    /** The figures dial's late line, when the pending revision has one. */
    readonly conclusion?: string;
  };
}

/**
 * `.answerReview()`'s state for the same request, kept apart from the
 * evidence repair (`EvidenceRecoveryCheckpoint`): the mode the request chose
 * (`choose` runs once per request, so a replay restores it rather than asking
 * again), and — when the review's one re-ask was spent — what it showed and,
 * when the request that carried the review did not complete, its unsent
 * carrier. Restored only when retrying the same failed request
 * (`resumeOnError`), never on a new turn. Names, counts and the carrier only.
 */
export interface AnswerReviewCheckpoint {
  /** The mode this request chose. */
  readonly mode: import('./agent/answerReview/types.js').AnswerReviewMode;
  /** Present when the review re-asked the model on this request. */
  readonly spent?: true;
  /** With `spent`: how many recorded facts the review showed. */
  readonly shownFacts?: number;
  /** With `spent`: how many of the model's readings it showed. */
  readonly shownClaims?: number;
  /** With `spent`, only when the request carrying the review did not complete. */
  readonly pending?: { readonly instruction: string };
}

/**
 * JSON-serializable checkpoint of an in-progress agent run. Persist
 * to ANY durable store (Redis / Postgres / S3 / disk / queue) and
 * resume hours / days / deploys later via `agent.resumeOnError(...)`.
 *
 * **Versioned shape** — the runtime reads v1 and v2 and now writes v2.
 * Version 2 distinguishes checkpoints produced with catalog provenance.
 */
export interface AgentRunCheckpoint {
  /** Present on the opt-in whole-pass chart. Legacy charts omit this binding. */
  readonly passMode?: 'dynamic-whole-pass';
  /** This turn required an invocation-only reader. Its history may start a new turn,
   * but resumeOnError cannot reconstruct the original authorization or data. */
  readonly currentTurnDataRequired?: true;
  readonly turnCatalogCapture?: import('./agent/turnResourceCatalog/types.js').CatalogCapture;
  /** Private policy inputs for trusted checkpoint storage. Keep this field alongside the
   * checkpoint and out of logs and served records. History holds the shown arguments. */
  readonly innerCallPolicyArgs?: import('../redaction/innerCallPolicyCarrier.js').InnerCallPolicyCarrier;
  /** Host-kept native source index. It contains refs only and does not authenticate an imported checkpoint. */
  readonly sourceEvidence?: SourceEvidenceIndex;
  /** Private admitted negative evidence; keep checkpoints on the trusted host. */
  readonly negativeClaimState?: NegativeCheckpoint['negativeClaimState'];
  readonly resultIdentities?: NegativeCheckpoint['resultIdentities'];
  /** Schema version. Version 1 lacks a guarantee of catalog provenance. */
  readonly version: 1 | typeof AGENT_CHECKPOINT_VERSION;
  /** Method evidence bound to this checkpoint's completed answer. */
  readonly completedCodeExecution?: import('./agent/scripts/executionEvidence.js').CompletedCodeExecutionReceipt;
  /** `runId` of the FAILING run — lets the consumer correlate a
   *  persisted checkpoint back to the original run's observability.
   *  NOT reused on resume: `resumeOnError` starts a fresh run with a
   *  fresh `runId` (only the conversation history is restored). */
  readonly runId: string;
  /** Conversation history at the LAST completed iteration boundary
   *  (LLM messages). The next iteration retries from here. */
  readonly history: readonly LLMMessage[];
  /** Index of the last completed iteration in the FAILING run
   *  (diagnostic — not consumed on resume). The resumed run restores
   *  this history but re-seeds its own iteration counter at 1 with a
   *  full `maxIterations` budget. */
  readonly lastCompletedIteration: number;
  /** Original input message. Surfaces in observability + lets the
   *  consumer correlate checkpoint to the user's request. */
  readonly originalInput: { readonly message: string };
  /** Wall-clock when the checkpoint was captured. Diagnostic only. */
  readonly checkpointedAt: number;
  /**
   * The same request's bounded evidence repair. `resumeOnError` restores this
   * budget and any unsent feedback; `run({ continueFrom })` adds a new human
   * turn and deliberately starts a fresh repair budget. Not conversation text.
   * Absent for checkpoints written before request-scoped recovery.
   */
  readonly evidenceRecovery?: EvidenceRecoveryCheckpoint;
  /** One source-declaration correction was spent on this request. Same-request
   * recovery retains it; a new human turn resets it. Contains no source values. */
  readonly sourceDeclarationCorrection?: { readonly spent: true };
  /** `.answerReview()`'s mode for this request and, when its re-ask was spent,
   * what it showed and its unsent carrier when that request did not complete.
   * Same-request recovery retains it; a new human turn resets it. Never under
   * `evidenceRecovery`, whose `revisionSpent` would spend the evidence revision. */
  readonly answerReview?: AnswerReviewCheckpoint;
  /** Bounded, private tool proof from the failed request, used only by `resumeOnError`. */
  readonly toolTurnEvidence?: import('./agent/recordedCalls/toolTurnCheckpoint.js').ToolTurnEvidence;
  /**
   * The sign-ins that were missing under `onAuthorizationRequired: 'tell-model'` where `history` ends, and those that
   * the failed pass missed: the service, the tool and the pass, never the link. Used only by `resumeOnError`, which then ends with `CredentialConsentRequiredError`
   * instead of an answer, unless a call gets the sign-in after all. Absent when none is missing, and an optional field
   * is no format change: a runtime that does not know it ignores it.
   */
  readonly missingSignIns?: readonly import('./agent/missingSignIn.js').MissingSignIn[];
  /** Private request context for a signed, unfinished tool turn. It belongs in
   * trusted checkpoint storage and is used only to retry the same request. */
  readonly requestReplay?: import('./agent/requestTurn/state.js').RequestReplayValue;
  /**
   * Every span this conversation folded into a summary, oldest first — what
   * makes a compacted conversation still a provable one after the process
   * that compacted it is gone.
   *
   * Written by `.compaction()`; absent on a conversation that never folded,
   * and absent on one stored by a runtime older than 8.2. Under the default
   * `retain: 'conversation'` each span carries the folded messages verbatim;
   * under `retain: 'discard'` the span is still here, naming what left, and
   * only `messages` is absent.
   *
   * Join a summary in {@link history} to its span with `foldedSpanFor(...)` —
   * by content fingerprint, never by index, because a later fold moves every
   * index after it.
   *
   * **Version 1 still, deliberately.** An optional field is not a format
   * change: a runtime that has never heard of `folded` reads this checkpoint,
   * ignores it, and continues the conversation correctly — the summary is an
   * ordinary message in `history` either way. Bumping the version would make
   * an older deployment REFUSE a session it can serve perfectly well, which is
   * the opposite of what the version field is for.
   */
  readonly folded?: readonly FoldedSpan[];
  /**
   * The model's standings on its tool results (9.101.0) — the committed
   * `AgentState.findingsLedger`, carried so a continued conversation keeps
   * what the model already called a fact, left open, ruled out or dismissed,
   * instead of re-deriving it from results the store no longer serves whole.
   *
   * Written only when the run's ledger is non-empty; absent on every
   * conversation whose agent never called `.findings()` and on any stored by
   * a runtime older than 9.101.0 — the {@link folded} rule: an optional field
   * is not a format change, and a runtime that has never heard of this key
   * reads the checkpoint, ignores it, and continues correctly. The rows are
   * plain records and arrays only (the shape `recordFindings` writes), so
   * they round-trip through JSON and `structuredClone` unchanged.
   *
   * **Version 1 still**, by the same documented rule as {@link folded} /
   * {@link skillCursor}.
   */
  readonly findingsLedger?: FindingsLedger;
  /** Private omissions for prior declarations. Contains positions, native addresses and binding checks only. */
  readonly findingsDisputes?: import('./agent/findings/prior.js').FindingsDisputes;
  /** Paired with findingsDisputes. Restore both fields from the same checkpoint. */
  readonly findingsDisputeBinding?: string;
  /**
   * Private, opt-in exact evidence and reservation counters. Unlike historical
   * observations, this carrier can support later checks on the same request
   * when accompanied by the citation sources of the opted-in run.
   * Storage ownership/authenticity remains the checkpoint caller's obligation.
   */
  readonly claimVerification?: ClaimVerificationState;
  /** Private bounded locators beside the canonical receipt carrier. */
  readonly citationSources?: readonly StoredCitationSource[];
  /**
   * The conversation TURN the stored history ends on — the stored run's
   * `AgentState.turnNumber` — carried while an honesty layer is armed.
   *
   * Every ledger row filed while a layer is armed carries its `turn`, and the
   * answer's standing reads "this turn" by that stamp, so a stamp must never
   * repeat in one conversation. The count of user messages in `history` cannot
   * promise that: a window strategy or a compaction trims the stored history,
   * and the count repeats and goes backwards — an earlier turn's verdict would
   * then be folded as a later turn's. So the next run starts from this number:
   * `run({ continueFrom })` is the turn after it, `resumeOnError` the same
   * turn again. Written by both carriers (`checkpoint()` and the crash
   * checkpoint), and only while a layer is armed — every other checkpoint
   * keeps its exact byte shape.
   *
   * **Version 1 still**, by the same documented rule as {@link folded} /
   * {@link findingsLedger}: an optional field is not a format change, and a
   * runtime that has never heard of it continues the conversation correctly.
   */
  readonly turnNumber?: number;
  /**
   * The placement tickets the library issued whose `role: 'tool'` messages the
   * stored `history` still holds — so a continued conversation still knows
   * which ticket-shaped results are the library's own (`placedTickets.ts`).
   * Absent when there are none. Version 1 still, by the {@link folded} rule.
   */
  readonly placedTickets?: readonly PlacedTicket[];
  /**
   * WHO this conversation belongs to — the `identity` the stored run was
   * given, carried so that continuing it lands in the same namespace it
   * started in (9.2.0).
   *
   * Before this field, continuing a conversation re-seeded identity from the
   * resuming run's own id: every continued turn wrote its memory under a
   * FRESH `conversationId`, so turn two's facts were stored somewhere turn
   * three could not read them. Nothing threw, and the only symptom was an
   * agent that kept forgetting — the same class of failure as a store that
   * silently forgot everything looking exactly like a new user.
   *
   * Absent on a conversation stored before 9.2.0, and absent when the run
   * never got an explicit identity (the default is derived from a runId, and
   * carrying THAT forward would pin a whole conversation to one run's id).
   * An explicit `identity` on the continuing call always wins.
   *
   * **Version 1 still**, on the same reasoning as {@link folded}: an optional
   * field is not a format change, and a runtime that has never heard of it
   * continues the conversation correctly.
   */
  readonly identity?: MemoryIdentity;
  /**
   * WHERE the conversation's skill graph stood when the stored turn ended —
   * the graph cursor, carried so a continued conversation can default its
   * next turn's start to it (SG-C, 9.17.0).
   *
   * Written ONLY when the recording agent's graph declared
   * `continuity: 'conversation'`; under the default `'turn'` the field is
   * never written and the byte shape of every checkpoint is unchanged. On
   * the continuing side it is honored only under the same declaration, and
   * the RouteTurn cascade still judges it against the new message — an
   * inherited cursor is a sticky DEFAULT, not a lock. An id the continuing
   * graph does not know is dropped and recorded
   * (`turn_routed.droppedResume`), never silently parked.
   *
   * **Version 1 still**, by the same documented rule as {@link folded} /
   * {@link identity} / {@link agent}: an optional field is not a format
   * change — an older runtime ignores it and continues correctly.
   */
  readonly skillCursor?: string;
  /**
   * WHICH agent recorded this conversation — present only when that agent was
   * given an explicit `Agent.create({ id })` (9.2.0).
   *
   * A conversation is a transcript, and a transcript can be replayed on any
   * agent. Usually that is the point: a deploy that adds a tool or edits a
   * prompt must still be able to continue yesterday's conversations, so the
   * runtime cannot refuse on "the agent changed". But replaying the BILLING
   * agent's conversation on the SUPPORT agent is a different mistake, and it
   * used to be accepted in silence.
   *
   * The rule is the one the embedder fingerprint already uses: **ids decide
   * only when BOTH sides named themselves.** A default id (`'agent'`) is not
   * naming yourself, so the majority of callers — who never pass one — are
   * never refused. Two sides that both chose a name and chose different ones
   * are refused, by name.
   *
   * Version 1 still, for the same reason as the two fields above.
   */
  readonly agent?: { readonly id: string };
  /** Where the failure happened. Diagnostic — surfaces in oncall
   *  triage so you can tell "LLM 500 mid-iteration" from "tool
   *  threw" from "validation kept failing". */
  readonly failurePoint?: {
    readonly iteration: number;
    readonly phase: 'iteration' | 'tool' | 'llm' | 'unknown';
    /**
     * What was OPEN when it threw — `'call-llm'` for the model call, or the
     * declared name of the tool that was running (8.14.0).
     *
     * Absent when nothing was open (a failure between brackets), which is the
     * honest answer rather than a guess.
     *
     * **Never a URL, never a credential, never request or response content.**
     * Only the literal string `'call-llm'` or a tool name the app itself
     * declared. A checkpoint is persisted to Redis / Postgres / S3 and read by
     * whoever is on call; nothing that could carry a secret goes in it. Do not
     * "improve" this field into carrying the endpoint.
     */
    readonly stage?: string;
  };
}
