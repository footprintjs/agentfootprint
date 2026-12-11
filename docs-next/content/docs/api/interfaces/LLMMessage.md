---
title: LLMMessage
---

# Interface: LLMMessage

Defined in: [src/provider-contract/types/message.ts:7](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/message.ts#L7)

## Extends

- `MessageRecord`

## Properties

### answersAsk?

> `readonly` `optional` **answersAsk?**: [`TypedAnswerMark`](/docs/api/interfaces/TypedAnswerMark)

Defined in: [src/provider-contract/types/message.ts:229](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/message.ts#L229)

The library's mark on a person's typed answer: see [TypedAnswerMark](/docs/api/interfaces/TypedAnswerMark).

***

### callOccurrenceKey?

> `readonly` `optional` **callOccurrenceKey?**: `CallOccurrenceKey`

Defined in: [src/provider-contract/types/message.ts:13](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/message.ts#L13)

Recording-only address of a library-observed tool call. Omitted from provider requests.

***

### calls?

> `readonly` `optional` **calls?**: readonly `InnerCallRan`[]

Defined in: [src/provider-contract/types/message.ts:231](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/message.ts#L231)

On a `role: 'tool'` message: the calls its tool made through `ctx.tools` that ran (`./innerCalls.ts`); never sent.

***

### content

> `readonly` **content**: `string`

Defined in: [src/provider-contract/types/message.ts:9](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/message.ts#L9)

***

### ephemeral?

> `readonly` `optional` **ephemeral?**: `boolean`

Defined in: [src/provider-contract/types/message.ts:100](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/message.ts#L100)

v2.13 — PERSISTENCE flag (NOT a visibility flag). When `true`:
  • The message IS sent to the LLM as part of the next request
    (visible to the model, counts toward its context window).
  • The message is OBSERVABLE via narrative/recorders/audit log
    (visible to humans for debugging + forensics).
  • The message is NOT persisted to `scope.history` after the gate
    loop that produced it completes — long-term memory writes,
    `getNarrative()` snapshots, and downstream consumers see only
    non-ephemeral messages.

Use case: Instructor-style schema retry. The reliability gate
appends `{ role: 'user', content: feedbackForLLM, ephemeral: true }`
before retry — the LLM sees the validation feedback for the next
call, but the conversation history (and any memory persistence
downstream) sees only the final accepted exchange.

Audit-trail safety: ephemeral DOES NOT mean invisible to security
review. `getNarrative()`, recorders, and the typed-event stream all
see ephemeral messages; only the persistent conversation log filters
them out. An attacker cannot use the ephemeral marker to construct
audit-invisible prompts.

***

### foldedExempt?

> `readonly` `optional` **foldedExempt?**: readonly `string`[]

Defined in: [src/provider-contract/types/message.ts:227](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/message.ts#L227)

THE EXEMPTION LINEAGE OF A FOLD — on a compaction summary frame
(`core/agent/window/summarize.ts` · `buildSummaryMessage`), the lookup
forms the EXEMPT corpus held for the messages this summary folded away:
the person's and the app's user/system turns (and the lineage of any
earlier summary inside the span), taken from those ORIGINAL messages at
fold time by `core/agent/evidence/evidenceIndex.ts` · `exemptLineageOf`.

The summary's own TEXT is a model's claim, so it exempts nothing
(`evidenceIndex.ts` · `exemptFromRun` skips the frame's content and reads
this field instead). Without the field a value the person gave in a
folded turn would lose its exemption; without skipping the text, a value
the summarizer invented would gain one.

Rides the summary wherever the history goes (the conversation checkpoint
included), so a restored summary keeps the lineage it was folded with; a
summary frame WITHOUT it (hand-built, or folded before this field
existed) exempts nothing. Absent when the fold carried no exempt value.

**Never reaches a provider.** `core/agent/composeRequest.ts` ·
`stripFrameworkFields` removes it with the other framework fields.

***

### injectedBy?

> `readonly` `optional` **injectedBy?**: `object`

Defined in: [src/provider-contract/types/message.ts:120](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/message.ts#L120)

v7.21 — WHO let this message into the window.

Stamped by the agent's `Deliver` stage on a message that came from a
`slot: 'messages'` Injection rather than from the conversation. It is the
stable marker the messages slot reads to attribute the message to its
injection (source / sourceId / reason) instead of inferring a baseline
source from the role — so one wire message produces exactly one
`context.injected` record, naming whoever put it there.

**Never reaches a provider.** `callLLM` strips this field from every
message before the request is handed to `provider.complete()` / `stream()`,
so no adapter — first-party or consumer-authored — can leak framework
metadata onto a wire, even one that serializes a message wholesale.
Stripping removes a field, never a message, so wire indices are unchanged
(which is what lets a `CacheMarker{field:'messages'}` name a real position).

Absent on every message that came from the conversation itself.

#### flavor

> `readonly` **flavor**: `ContextSource`

The injection's flavor — the `source` the slot records.

#### injectionId

> `readonly` **injectionId**: `string`

The `Injection.id` that produced this message.

#### iteration

> `readonly` **iteration**: `number`

The ReAct iteration whose boundary delivered it.

#### reason?

> `readonly` `optional` **reason?**: `string`

The injection's description, when it had one.

***

### innerOccurrenceReceipt?

> `readonly` `optional` **innerOccurrenceReceipt?**: `InnerOccurrenceReceipt`

Defined in: [src/provider-contract/types/message.ts:232](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/message.ts#L232)

***

### notDispatched?

> `readonly` `optional` **notDispatched?**: `object`

Defined in: [src/provider-contract/types/message.ts:172](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/message.ts#L172)

9.113.0 — this `role: 'tool'` message answers a call that was NEVER
DISPATCHED. The library wrote it; no gate judged the call and no tool ran.

Stamped by the batch settlement (`core/agent/stages/toolCalls/batch/settlementOperations.ts` ·
`settleBatch`, which takes each copy from `notDispatchedMarker`). The
model proposed several calls in one turn, one of them paused the run, and
the resume answered each call after it with a fixed sentence
(`notDispatchedResult`) instead of running it. The sentence is what the
MODEL reads. This field is the same fact as data, for the readers that ask
"did this call run?" or "is this message a tool's result?":
`security/extractSequence.ts` · `extractSequence`, which builds the
`sequence` a permission policy judges (pairing each marker with the ONE
proposal it answers, by position — a provider may reuse an id); the
empty-lookup check's producer corpus (`toolCalls/evidence/producerCorpus.ts` ·
`producerCorpusOf`); the check-in evidence trail
(`core/checkin.ts` · `CheckInTrail` — its `toolCalls` are the calls
already completed); the window's result naming
(`core/agent/window/toolNames.ts` · `toolNameOfMessage` — the
last-tool-result pin, the drop notice, the dangling-reference check); and
the trace toolpack's `inspect_tool_call`
(`trace-toolpack/traceToolpack/toolCallJournal.ts` · `notDispatchedOf`); and, under
`.findings()`, the offer, the identity source, the findings DATA's `undeclaredResultIds`
(and the replay-only piece's `undeclared:` line), the collapse, the window's
`droppedStandings` and a turn's standing (`core/agent/findings/offer.ts`,
`findings/context.ts` · `findingsContext`, `findings/serve.ts` · `collapseJudged`,
`stages/window.ts`, `core/agent/window/ledgerFactPins.ts` · `turnStandingOf` — the
`'ledger-fact'` pin and `WindowStrategyInput.standingOf`) — a settled message is not a
result to judge. None of them parses the sentence.

**One definition, two carriers.** The settled call's two brackets on the
event stream carry the same fact under the same name, typed off THIS field
(`events/payloads/stream.ts` · `ToolStartPayload.notDispatched`,
`ToolEndPayload.notDispatched`), so a reader of the stream alone never has
to guess from a `durationMs: 0` bracket whether the call ran.

**Never reaches a provider.** `core/agent/composeRequest.ts` ·
`stripFrameworkFields` removes it with `injectedBy` before a request
exists, so the wire carries the sentence and nothing else.

Absent on every other message.

#### pausedCall

> `readonly` **pausedCall**: `object`

The call in the same batch the run paused on — the one the sentence names.

##### pausedCall.toolCallId

> `readonly` **toolCallId**: `string`

##### pausedCall.toolName

> `readonly` **toolName**: `string`

***

### outcome?

> `readonly` `optional` **outcome?**: `"refused"` \| `"failed"`

Defined in: [src/provider-contract/types/message.ts:27](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/message.ts#L27)

`role: 'tool'` only: the call did not complete, as the dispatch recorded it (`callOutcomeOf`). `'refused'`: stopped before it ran, or it ran and declared `'denied'`.
`'failed'`: it threw, its result was withheld, or it declared `'failure'` / `'invalid'`. Absent: it completed.
Not whether `execute` was entered. Never derived from `content`; read by `checkin.ts` · `buildTrail`. The provider request projects only `toolResultStatus`.

***

### replay?

> `readonly` `optional` **replay?**: `MessageReplay`

Defined in: [src/provider-contract/types/message.ts:76](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/message.ts#L76)

Replay layout and local consistency evidence (including known loss); JSON/checkpoint safe.

***

### replyOrigin?

> `readonly` `optional` **replyOrigin?**: `object`

Defined in: [src/provider-contract/toolResultRecord.ts:74](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/toolResultRecord.ts#L74)

Who supplied the accepted reply, including after an output-policy rewrite.
A mark from a checkpoint is its writer's declaration. Only the run's own
request and usage receipts can establish a provider call or its cost.

#### kind

> `readonly` **kind**: `"model"` \| `"host"`

#### runId

> `readonly` **runId**: `string`

#### Inherited from

`MessageRecord.replyOrigin`

***

### reportedStatus?

> `readonly` `optional` **reportedStatus?**: `ReportedToolStatus`

Defined in: [src/provider-contract/types/message.ts:29](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/message.ts#L29)

Tool-only status of an admitted return. Never derived from `content` or sent to a provider.

***

### role

> `readonly` **role**: `ContextRole`

Defined in: [src/provider-contract/types/message.ts:8](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/message.ts#L8)

***

### skillListing?

> `readonly` `optional` **skillListing?**: `object`

Defined in: [src/provider-contract/toolResultRecord.ts:67](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/toolResultRecord.ts#L67)

Catalog IDs actually returned by the library adapter. Never sent to a provider.

#### ids

> `readonly` **ids**: readonly `string`[]

#### kind

> `readonly` **kind**: `"unknown"` \| `"rows"` \| `"derived"`

#### Inherited from

`MessageRecord.skillListing`

***

### thinkingBlocks?

> `readonly` `optional` **thinkingBlocks?**: readonly `ThinkingBlock`[]

Defined in: [src/provider-contract/types/message.ts:74](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/message.ts#L74)

v2.14 — Thinking blocks emitted by the LLM on assistant turns.

Required for Anthropic extended-thinking + tool-use flows: signed
blocks MUST be echoed BYTE-EXACT in subsequent assistant turns or
Anthropic's API rejects with 400. The framework persists blocks
here so the AnthropicProvider's serializer (Phase 4b) can restore
them on the next request.

**Persistence model — DIFFERENT from `ephemeral`:**
  - `ephemeral` messages: NOT persisted to scope.history
  - `thinkingBlocks`: PERSISTED (required for signature round-trip)

Visible to recorders + audit by default. Use
`RedactionPolicy.thinkingPatterns` (Phase 3) to scrub sensitive
reasoning content before audit-log adapters fire.

Empty array OR undefined when no thinking is present (most calls).

***

### toolArgumentsFailure?

> `readonly` `optional` **toolArgumentsFailure?**: `object`

Defined in: [src/provider-contract/types/message.ts:21](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/message.ts#L21)

For a refused `role: 'tool'` result only: the same finite argument failure
carried by its attempted call. Anthropic projects this pair as recovery
text, never as a successful parse of substituted empty input.

#### reason

> `readonly` **reason**: `"invalid-json"` \| `"invalid-argument-shape"` \| `"incomplete-stream"`

***

### toolCallId?

> `readonly` `optional` **toolCallId?**: `string`

Defined in: [src/provider-contract/types/message.ts:11](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/message.ts#L11)

For `role: 'tool'` — the tool_use id this result corresponds to.

***

### toolCalls?

> `readonly` `optional` **toolCalls?**: readonly `Omit`\<\{ `args`: `Readonly`\<`Record`\<`string`, `unknown`\>\>; `argumentsFailure?`: \{ `reason`: `"invalid-json"` \| `"invalid-argument-shape"` \| `"incomplete-stream"`; \}; `id`: `string`; `name`: `string`; `providerMeta?`: `Readonly`\<`Record`\<`string`, `unknown`\>\>; \}, `"argumentsFailure"`\> & `Pick`\<`LLMMessage`, `"callOccurrenceKey"`\> & `object`[]

Defined in: [src/provider-contract/types/message.ts:51](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/message.ts#L51)

For `role: 'assistant'` only — the tool calls the LLM requested in this
turn. Required for providers (Anthropic, OpenAI) that need to round-trip
tool_use blocks across iterations: when the next `complete()` includes
a `role: 'tool'` message, the provider reconstructs the matching
`tool_use` block on the previous assistant turn from this field.
Empty array on text-only turns; undefined for non-assistant roles.

`providerMeta` (9.29.0) rides back UNCHANGED — it is the same bag the
response put there, and for Gemini it holds the `thoughtSignature` without
which the model refuses the turn after a tool call. See
[LLMResponse](/docs/api/interfaces/LLMResponse)'s `toolCalls[].providerMeta`, sent unchanged. The recording
address survives native pause and resume and is stripped before transport.

***

### toolChars?

> `readonly` `optional` **toolChars?**: `number`

Defined in: [src/provider-contract/types/message.ts:204](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/message.ts#L204)

THE TOOL-BYTES BOUNDARY (honesty layer 2) — on a `role: 'tool'` message
whose `content` the library annotated with a note that carries a VALUE
(the inputs layer's "the call ran with "2h", the value the tool's rule
assumes"), the length of the tool's OWN delivered text: `content` up to
this index is the tool's; everything after it is the library's.

Every reader that treats a result's content as the TOOL's words reads
through the cut, and through ONE owner of it (`lib/toolBytes.ts` ·
`toolBytesOf`): the evidence index (`core/agent/evidence/evidenceIndex.ts`
· `evidenceFromHistory`), so a value that sits only in the note grounds no
answer — without it, the next call could cite this result as the source of
"2h" and an assumption would become an observed value; the answer's
standing (`core/agent/assessment/assess.ts` · `assessAnswer`) and the
answer account's in-view results (`answer-account/facts/inView.ts`),
so the note never breaks the one emptiness reader's parse and hides an
empty or absent result; the unsupported-argument seam's grounded corpus
(`core/agent/stages/callLLM/prepareCall.ts`, cut on the committed twin — the wire copy
has lost this field) and the empty-lookup seam's producer corpus
(`core/agent/stages/toolCalls/evidence/producerCorpus.ts` · `producerCorpusOf`), so the note never
vouches for an argument. The model still reads the whole `content`: it
needs the value to reason about what ran.

**Never reaches a provider.** `core/agent/composeRequest.ts` ·
`stripFrameworkFields` removes it with `injectedBy` and `notDispatched`.
Present only on a message the layer annotated, so every other run indexes
exactly what it always did.

***

### toolDeclaredFailure?

> `readonly` `optional` **toolDeclaredFailure?**: `DeclaredToolFailureRecord`

Defined in: [src/provider-contract/toolResultRecord.ts:61](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/toolResultRecord.ts#L61)

#### Inherited from

`MessageRecord.toolDeclaredFailure`

***

### toolFailureCategory?

> `readonly` `optional` **toolFailureCategory?**: `ToolFailureCategory`

Defined in: [src/provider-contract/toolResultRecord.ts:60](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/toolResultRecord.ts#L60)

The engine category of a thrown tool failure, without the error text.

#### Inherited from

`MessageRecord.toolFailureCategory`

***

### toolName?

> `readonly` `optional` **toolName?**: `string`

Defined in: [src/provider-contract/types/message.ts:15](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/message.ts#L15)

For `role: 'tool'` — the tool name this result corresponds to.

***

### toolOutputCounts?

> `readonly` `optional` **toolOutputCounts?**: `ToolOutputCounts`

Defined in: [src/provider-contract/toolResultRecord.ts:58](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/toolResultRecord.ts#L58)

Printed output counts from an admitted native return. Kept off the provider wire.

#### Inherited from

`MessageRecord.toolOutputCounts`

***

### toolResultDisposition?

> `readonly` `optional` **toolResultDisposition?**: `"rewritten"` \| `"withheld"`

Defined in: [src/provider-contract/toolResultRecord.ts:49](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/toolResultRecord.ts#L49)

A host's after-tool rule withheld or replaced this result. Kept off the provider wire.

#### Inherited from

`MessageRecord.toolResultDisposition`

***

### toolResultExecution?

> `readonly` `optional` **toolResultExecution?**: `"returned"` \| `"not-entered"` \| `"threw"` \| `"returned-unserved"`

Defined in: [src/provider-contract/toolResultRecord.ts:56](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/toolResultRecord.ts#L56)

Whether the tool was entered and returned. `returned-unserved` means a
framework refusal or cap replaced its return. Host rules are recorded
separately by `toolResultDisposition`. Artifact tickets carry the result.

#### Inherited from

`MessageRecord.toolResultExecution`

***

### toolResultOrigin?

> `readonly` `optional` **toolResultOrigin?**: `"outcome-unknown"` \| `"not-entered"` \| `"input-cancelled"`

Defined in: [src/provider-contract/toolResultRecord.ts:47](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/toolResultRecord.ts#L47)

Producer-owned notice origin, recorded only under findings admission.
`not-entered` means the producer refused before tool.execute; an error
thrown inside execute remains a result. `input-cancelled` is the host's
notice, not a completed result, and says nothing about prior tool entry.
`outcome-unknown` is the host's notice for a call left open by a run that
stopped after a person's decision was used (`hosting/answeredPause.ts`):
whether it entered is not known, and the notice is not its result.
Absent on old history: no missing origin is reconstructed from text.
JSON/checkpoint safe; stripFrameworkFields removes it before transport.

#### Inherited from

`MessageRecord.toolResultOrigin`

***

### toolResultStatus?

> `readonly` `optional` **toolResultStatus?**: `"error"`

Defined in: [src/provider-contract/types/message.ts:36](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/message.ts#L36)

For a provider request's tool message: a recorded failed or refused
outcome, reduced to the wire's single error bit. Supported Bedrock
Converse models receive it as the tool result's status. Content,
incomplete-work statuses and recording reasons are independent.

***

### toolSkillBody?

> `readonly` `optional` **toolSkillBody?**: `ToolSkillBodyRecord`

Defined in: [src/provider-contract/toolResultRecord.ts:50](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/toolResultRecord.ts#L50)

#### Inherited from

`MessageRecord.toolSkillBody`
