---
title: AgentRunCheckpoint
---

# Interface: AgentRunCheckpoint

Defined in: [src/core/runCheckpointTypes.ts:64](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L64)

JSON-serializable checkpoint of an in-progress agent run. Persist
to ANY durable store (Redis / Postgres / S3 / disk / queue) and
resume hours / days / deploys later via `agent.resumeOnError(...)`.

**Versioned shape** — the runtime reads v1 and v2 and now writes v2.
Version 2 distinguishes checkpoints produced with catalog provenance.

## Properties

### agent?

> `readonly` `optional` **agent?**: `object`

Defined in: [src/core/runCheckpointTypes.ts:269](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L269)

WHICH agent recorded this conversation — present only when that agent was
given an explicit `Agent.create({ id })` (9.2.0).

A conversation is a transcript, and a transcript can be replayed on any
agent. Usually that is the point: a deploy that adds a tool or edits a
prompt must still be able to continue yesterday's conversations, so the
runtime cannot refuse on "the agent changed". But replaying the BILLING
agent's conversation on the SUPPORT agent is a different mistake, and it
used to be accepted in silence.

The rule is the one the embedder fingerprint already uses: **ids decide
only when BOTH sides named themselves.** A default id (`'agent'`) is not
naming yourself, so the majority of callers — who never pass one — are
never refused. Two sides that both chose a name and chose different ones
are refused, by name.

Version 1 still, for the same reason as the two fields above.

#### id

> `readonly` **id**: `string`

***

### answerReview?

> `readonly` `optional` **answerReview?**: `AnswerReviewCheckpoint`

Defined in: [src/core/runCheckpointTypes.ts:115](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L115)

`.answerReview()`'s mode for this request and, when its re-ask was spent,
what it showed and its unsent carrier when that request did not complete.
Same-request recovery retains it; a new human turn resets it. Never under
`evidenceRecovery`, whose `revisionSpent` would spend the evidence revision.

***

### checkpointedAt

> `readonly` **checkpointedAt**: `number`

Defined in: [src/core/runCheckpointTypes.ts:100](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L100)

Wall-clock when the checkpoint was captured. Diagnostic only.

***

### citationSources?

> `readonly` `optional` **citationSources?**: readonly `StoredCitationSource`[]

Defined in: [src/core/runCheckpointTypes.ts:181](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L181)

Private bounded locators beside the canonical receipt carrier.

***

### claimVerification?

> `readonly` `optional` **claimVerification?**: `ClaimVerificationState`

Defined in: [src/core/runCheckpointTypes.ts:179](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L179)

Private, opt-in exact evidence and reservation counters. Unlike historical
observations, this carrier can support later checks on the same request
when accompanied by the citation sources of the opted-in run.
Storage ownership/authenticity remains the checkpoint caller's obligation.

***

### completedCodeExecution?

> `readonly` `optional` **completedCodeExecution?**: `CompletedCodeExecutionReceipt`

Defined in: [src/core/runCheckpointTypes.ts:82](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L82)

Method evidence bound to this checkpoint's completed answer.

***

### currentTurnDataRequired?

> `readonly` `optional` **currentTurnDataRequired?**: `true`

Defined in: [src/core/runCheckpointTypes.ts:69](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L69)

This turn required an invocation-only reader. Its history may start a new turn,
but resumeOnError cannot reconstruct the original authorization or data.

***

### evidenceRecovery?

> `readonly` `optional` **evidenceRecovery?**: `EvidenceRecoveryCheckpoint`

Defined in: [src/core/runCheckpointTypes.ts:107](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L107)

The same request's bounded evidence repair. `resumeOnError` restores this
budget and any unsent feedback; `run({ continueFrom })` adds a new human
turn and deliberately starts a fresh repair budget. Not conversation text.
Absent for checkpoints written before request-scoped recovery.

***

### failurePoint?

> `readonly` `optional` **failurePoint?**: `object`

Defined in: [src/core/runCheckpointTypes.ts:273](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L273)

Where the failure happened. Diagnostic — surfaces in oncall
 triage so you can tell "LLM 500 mid-iteration" from "tool
 threw" from "validation kept failing".

#### iteration

> `readonly` **iteration**: `number`

#### phase

> `readonly` **phase**: `"iteration"` \| `"unknown"` \| `"tool"` \| `"llm"`

#### stage?

> `readonly` `optional` **stage?**: `string`

What was OPEN when it threw — `'call-llm'` for the model call, or the
declared name of the tool that was running (8.14.0).

Absent when nothing was open (a failure between brackets), which is the
honest answer rather than a guess.

**Never a URL, never a credential, never request or response content.**
Only the literal string `'call-llm'` or a tool name the app itself
declared. A checkpoint is persisted to Redis / Postgres / S3 and read by
whoever is on call; nothing that could carry a secret goes in it. Do not
"improve" this field into carrying the endpoint.

***

### findingsDisputeBinding?

> `readonly` `optional` **findingsDisputeBinding?**: `string`

Defined in: [src/core/runCheckpointTypes.ts:172](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L172)

Paired with findingsDisputes. Restore both fields from the same checkpoint.

***

### findingsDisputes?

> `readonly` `optional` **findingsDisputes?**: `FindingsDisputes`

Defined in: [src/core/runCheckpointTypes.ts:170](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L170)

Private omissions for prior declarations. Contains positions, native addresses and binding checks only.

***

### findingsLedger?

> `readonly` `optional` **findingsLedger?**: [`FindingsLedger`](/docs/api/type-aliases/FindingsLedger)

Defined in: [src/core/runCheckpointTypes.ts:168](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L168)

The model's standings on its tool results (9.101.0) — the committed
`AgentState.findingsLedger`, carried so a continued conversation keeps
what the model already called a fact, left open, ruled out or dismissed,
instead of re-deriving it from results the store no longer serves whole.

Written only when the run's ledger is non-empty; absent on every
conversation whose agent never called `.findings()` and on any stored by
a runtime older than 9.101.0 — the [folded](/docs/api/interfaces/AgentRunCheckpoint#folded) rule: an optional field
is not a format change, and a runtime that has never heard of this key
reads the checkpoint, ignores it, and continues correctly. The rows are
plain records and arrays only (the shape `recordFindings` writes), so
they round-trip through JSON and `structuredClone` unchanged.

**Version 1 still**, by the same documented rule as [folded](/docs/api/interfaces/AgentRunCheckpoint#folded) /
[skillCursor](/docs/api/interfaces/AgentRunCheckpoint#skillcursor).

***

### folded?

> `readonly` `optional` **folded?**: readonly [`FoldedSpan`](/docs/api/interfaces/FoldedSpan)[]

Defined in: [src/core/runCheckpointTypes.ts:150](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L150)

Every span this conversation folded into a summary, oldest first — what
makes a compacted conversation still a provable one after the process
that compacted it is gone.

Written by `.compaction()`; absent on a conversation that never folded,
and absent on one stored by a runtime older than 8.2. Under the default
`retain: 'conversation'` each span carries the folded messages verbatim;
under `retain: 'discard'` the span is still here, naming what left, and
only `messages` is absent.

Join a summary in [history](/docs/api/interfaces/AgentRunCheckpoint#history) to its span with `foldedSpanFor(...)` —
by content fingerprint, never by index, because a later fold moves every
index after it.

**Version 1 still, deliberately.** An optional field is not a format
change: a runtime that has never heard of `folded` reads this checkpoint,
ignores it, and continues the conversation correctly — the summary is an
ordinary message in `history` either way. Bumping the version would make
an older deployment REFUSE a session it can serve perfectly well, which is
the opposite of what the version field is for.

***

### history

> `readonly` **history**: readonly [`LLMMessage`](/docs/api/interfaces/LLMMessage)[]

Defined in: [src/core/runCheckpointTypes.ts:90](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L90)

Conversation history at the LAST completed iteration boundary
 (LLM messages). The next iteration retries from here.

***

### identity?

> `readonly` `optional` **identity?**: `MemoryIdentity`

Defined in: [src/core/runCheckpointTypes.ts:230](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L230)

WHO this conversation belongs to — the `identity` the stored run was
given, carried so that continuing it lands in the same namespace it
started in (9.2.0).

Before this field, continuing a conversation re-seeded identity from the
resuming run's own id: every continued turn wrote its memory under a
FRESH `conversationId`, so turn two's facts were stored somewhere turn
three could not read them. Nothing threw, and the only symptom was an
agent that kept forgetting — the same class of failure as a store that
silently forgot everything looking exactly like a new user.

Absent on a conversation stored before 9.2.0, and absent when the run
never got an explicit identity (the default is derived from a runId, and
carrying THAT forward would pin a whole conversation to one run's id).
An explicit `identity` on the continuing call always wins.

**Version 1 still**, on the same reasoning as [folded](/docs/api/interfaces/AgentRunCheckpoint#folded): an optional
field is not a format change, and a runtime that has never heard of it
continues the conversation correctly.

***

### innerCallPolicyArgs?

> `readonly` `optional` **innerCallPolicyArgs?**: `Readonly`\<`Record`\<`string`, `Readonly`\<`Record`\<`string`, `unknown`\>\>\>\>

Defined in: [src/core/runCheckpointTypes.ts:73](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L73)

Private policy inputs for trusted checkpoint storage. Keep this field alongside the
checkpoint and out of logs and served records. History holds the shown arguments.

***

### lastCompletedIteration

> `readonly` **lastCompletedIteration**: `number`

Defined in: [src/core/runCheckpointTypes.ts:95](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L95)

Index of the last completed iteration in the FAILING run
 (diagnostic — not consumed on resume). The resumed run restores
 this history but re-seeds its own iteration counter at 1 with a
 full `maxIterations` budget.

***

### missingSignIns?

> `readonly` `optional` **missingSignIns?**: readonly `MissingSignIn`[]

Defined in: [src/core/runCheckpointTypes.ts:124](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L124)

The sign-ins that were missing under `onAuthorizationRequired: 'tell-model'` where `history` ends, and those that
the failed pass missed: the service, the tool and the pass, never the link. Used only by `resumeOnError`, which then ends with `CredentialConsentRequiredError`
instead of an answer, unless a call gets the sign-in after all. Absent when none is missing, and an optional field
is no format change: a runtime that does not know it ignores it.

***

### negativeClaimState?

> `readonly` `optional` **negativeClaimState?**: `NegativeRuntimeState`

Defined in: [src/core/runCheckpointTypes.ts:77](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L77)

Private admitted negative evidence; keep checkpoints on the trusted host.

***

### originalInput

> `readonly` **originalInput**: `object`

Defined in: [src/core/runCheckpointTypes.ts:98](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L98)

Original input message. Surfaces in observability + lets the
 consumer correlate checkpoint to the user's request.

#### message

> `readonly` **message**: `string`

***

### passMode?

> `readonly` `optional` **passMode?**: `"dynamic-whole-pass"`

Defined in: [src/core/runCheckpointTypes.ts:66](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L66)

Present on the opt-in whole-pass chart. Legacy charts omit this binding.

***

### placedTickets?

> `readonly` `optional` **placedTickets?**: readonly `PlacedTicket`[]

Defined in: [src/core/runCheckpointTypes.ts:208](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L208)

The placement tickets the library issued whose `role: 'tool'` messages the
stored `history` still holds — so a continued conversation still knows
which ticket-shaped results are the library's own (`placedTickets.ts`).
Absent when there are none. Version 1 still, by the [folded](/docs/api/interfaces/AgentRunCheckpoint#folded) rule.

***

### requestReplay?

> `readonly` `optional` **requestReplay?**: `RequestReplayValue`

Defined in: [src/core/runCheckpointTypes.ts:127](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L127)

Private request context for a signed, unfinished tool turn. It belongs in
trusted checkpoint storage and is used only to retry the same request.

***

### resultIdentities?

> `readonly` `optional` **resultIdentities?**: `ClaimVerificationState`

Defined in: [src/core/runCheckpointTypes.ts:78](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L78)

***

### runId

> `readonly` **runId**: `string`

Defined in: [src/core/runCheckpointTypes.ts:87](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L87)

`runId` of the FAILING run — lets the consumer correlate a
 persisted checkpoint back to the original run's observability.
 NOT reused on resume: `resumeOnError` starts a fresh run with a
 fresh `runId` (only the conversation history is restored).

***

### skillCursor?

> `readonly` `optional` **skillCursor?**: `string`

Defined in: [src/core/runCheckpointTypes.ts:249](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L249)

WHERE the conversation's skill graph stood when the stored turn ended —
the graph cursor, carried so a continued conversation can default its
next turn's start to it (SG-C, 9.17.0).

Written ONLY when the recording agent's graph declared
`continuity: 'conversation'`; under the default `'turn'` the field is
never written and the byte shape of every checkpoint is unchanged. On
the continuing side it is honored only under the same declaration, and
the RouteTurn cascade still judges it against the new message — an
inherited cursor is a sticky DEFAULT, not a lock. An id the continuing
graph does not know is dropped and recorded
(`turn_routed.droppedResume`), never silently parked.

**Version 1 still**, by the same documented rule as [folded](/docs/api/interfaces/AgentRunCheckpoint#folded) /
[identity](/docs/api/interfaces/AgentRunCheckpoint#identity) / [agent](/docs/api/interfaces/AgentRunCheckpoint#agent): an optional field is not a format
change — an older runtime ignores it and continues correctly.

***

### sourceDeclarationCorrection?

> `readonly` `optional` **sourceDeclarationCorrection?**: `object`

Defined in: [src/core/runCheckpointTypes.ts:110](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L110)

One source-declaration correction was spent on this request. Same-request
recovery retains it; a new human turn resets it. Contains no source values.

#### spent

> `readonly` **spent**: `true`

***

### sourceEvidence?

> `readonly` `optional` **sourceEvidence?**: [`SourceEvidenceIndex`](/docs/api/interfaces/SourceEvidenceIndex)

Defined in: [src/core/runCheckpointTypes.ts:75](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L75)

Host-kept native source index. It contains refs only and does not authenticate an imported checkpoint.

***

### toolTurnEvidence?

> `readonly` `optional` **toolTurnEvidence?**: `ToolTurnEvidence`

Defined in: [src/core/runCheckpointTypes.ts:117](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L117)

Bounded, private tool proof from the failed request, used only by `resumeOnError`.

***

### turnCatalogCapture?

> `readonly` `optional` **turnCatalogCapture?**: [`CatalogCapture`](/docs/api/interfaces/CatalogCapture)

Defined in: [src/core/runCheckpointTypes.ts:70](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L70)

***

### turnNumber?

> `readonly` `optional` **turnNumber?**: `number`

Defined in: [src/core/runCheckpointTypes.ts:201](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L201)

The conversation TURN the stored history ends on — the stored run's
`AgentState.turnNumber` — carried while an honesty layer is armed.

Every ledger row filed while a layer is armed carries its `turn`, and the
answer's standing reads "this turn" by that stamp, so a stamp must never
repeat in one conversation. The count of user messages in `history` cannot
promise that: a window strategy or a compaction trims the stored history,
and the count repeats and goes backwards — an earlier turn's verdict would
then be folded as a later turn's. So the next run starts from this number:
`run({ continueFrom })` is the turn after it, `resumeOnError` the same
turn again. Written by both carriers (`checkpoint()` and the crash
checkpoint), and only while a layer is armed — every other checkpoint
keeps its exact byte shape.

**Version 1 still**, by the same documented rule as [folded](/docs/api/interfaces/AgentRunCheckpoint#folded) /
[findingsLedger](/docs/api/interfaces/AgentRunCheckpoint#findingsledger): an optional field is not a format change, and a
runtime that has never heard of it continues the conversation correctly.

***

### version

> `readonly` **version**: `1` \| `2`

Defined in: [src/core/runCheckpointTypes.ts:80](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpointTypes.ts#L80)

Schema version. Version 1 lacks a guarantee of catalog provenance.
