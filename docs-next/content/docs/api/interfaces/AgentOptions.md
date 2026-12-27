---
title: AgentOptions
---

# Interface: AgentOptions

Defined in: [src/core/agent/types.ts:32](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L32)

## Extends

- `AgentObservationOptions`.`AgentSkillContextOptions`.`HostTurnOptions`

## Properties

### answerLayer?

> `readonly` `optional` **answerLayer?**: `AnswerLayerOptions`

Defined in: [src/core/agent/types.ts:184](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L184)

THE ANSWER LAYER (honesty layer 4) — fold the answer's standing at the
head of the final branch, from the run's committed record, and serve it
as data: `turn_end.answerAssessment` and one
`agentfootprint.answer.assessed` event (the value, the reason kinds, the
checks that ran — never a value). While it is armed the Route decider
files two witness rows the fold reads (the evidence gate's clean pass, an
answer given before its declared steps finished). `{ standingLine: true }`
also appends one line to a PROSE answer — refused beside
`.answerValidation()` and `.outputSchema()`; `{ standingLine: { when } }`
appends it only for the standings the mode names (`'always'`,
`'unless-consistent'`, `'not-sure-or-ask'` — `ask` in every mode), while
the standing still travels as data. With `Agent.create`, omission says
the line for `'not-sure-or-ask'` and keeps data only beside validation
or a schema. `false` turns the layer off, and `{ standingLine: false }`
keeps the data without the line. Prefer the builder's `.answerLayer()`.

***

### argumentAskContext?

> `readonly` `optional` **argumentAskContext?**: () => `Readonly`\<`Record`\<`string`, `unknown`\>\>

Defined in: [src/core/agent/types.ts:216](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L216)

THE INPUTS LAYER'S ASK (honesty layer 2) — the host's own context for the
one typed ask the library raises per batch when a call leaves an `ask`
argument out. Called each time such an ask is built; the object it
returns is spread into the ask's `context` BESIDE the library's reserved
key (`agentfootprint`), so a host that restores its own state from a
pending ask's `context` (a routing step, a screen id) reads it back on
resume exactly as it does for its own `requestInput`. Must return a plain
JSON object that does not use the reserved key — anything else is refused
(a `TypeError` naming this option) when the ask is built. Read only when
an ask is raised; absent → the ask's `context` carries the library's key
alone.

#### Returns

`Readonly`\<`Record`\<`string`, `unknown`\>\>

#### Example

```ts
Agent.create({ provider, model, argumentAskContext: () => ({ routing: { step: 'metrics' } }) })
```

***

### argumentHandoffs?

> `readonly` `optional` **argumentHandoffs?**: `object`

Defined in: [src/core/agent/types.ts:473](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L473)

Opt in to native argument handoff metadata with subflowCapture({ input: true })
from footprintjs/subflow-capture. Keep the same module instance. The host
must authorize both the parent and child when inspecting the recording.

#### captureFanoutHandoff

> `readonly` **captureFanoutHandoff**: `boolean`

#### captureInputHandoff

> `readonly` **captureInputHandoff**: `boolean`

#### subflowCapture

> `readonly` **subflowCapture**: `object`

***

### artifacts?

> `readonly` `optional` **artifacts?**: [`ArtifactStore`](/docs/api/interfaces/ArtifactStore) \| [`AgentArtifactsOptions`](/docs/api/interfaces/AgentArtifactsOptions)

Defined in: [src/core/agent/types.ts:618](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L618)

The artifact store (9.21.0) — the claim-check seam. When set, every tool's
`ctx.artifacts` is this store bound to the RUN's scope (the same
tenant/principal/conversation tuple memory scopes on, composed by the
framework — a tool can never name or widen it), and every mint / resolve /
sweep / refusal lands on the typed record as
`agentfootprint.artifacts.*`. From the main barrel:
`inMemoryArtifacts()`, `fileArtifacts({ directory })`,
`sqliteArtifacts({ file })` — or any `ArtifactStore`.

Since 9.22.0 the store also switches on the data legs: tools may declare
`wants` (ref arguments resolved at dispatch), the `present` tool is
auto-attached, and — via the object form — the operator may set the
placement threshold: `artifacts: { store, placement: { maxInlineChars } }`
checks any tool result over the threshold into the store and hands the
model the claim ticket instead ([AgentArtifactsOptions](/docs/api/interfaces/AgentArtifactsOptions)). The bare
`ArtifactStore` form stays exactly what it was: the store, no placement.

Unset — the default — the agent is byte-identical to earlier releases:
no events, no state, no `present` tool, and `ctx.artifacts` is a
fail-closed capability whose every method throws a teaching refusal
naming this option (`ctx.hasArtifacts` is the fact to branch on).

***

### cacheStrategy?

> `readonly` `optional` **cacheStrategy?**: `CacheStrategy`

Defined in: [src/core/agent/types.ts:1045](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L1045)

Optional explicit CacheStrategy override. Defaults to the strategy the
provider's declared `promptCaching` selects (`cacheStrategyFor` from
`agentfootprint/cache`): breakpoints for `anthropic()`, automatic for
`openai()`, none for a provider that declares nothing.

***

### caching?

> `readonly` `optional` **caching?**: `"off"`

Defined in: [src/core/agent/types.ts:1038](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L1038)

Global cache kill switch (v2.6+). `'off'` disables the cache
layer entirely — the CacheGate decider routes to `'no-markers'`
every iteration regardless of other rules. Default: caching
enabled (auto-resolved per provider via the strategy registry).

Use `'off'` for low-frequency agents (cron jobs running once per
hour) where the cache TTL guarantees zero cache hits and the
cache-write penalty isn't worth paying.

***

### checkColumnTypes?

> `readonly` `optional` **checkColumnTypes?**: `"warn"` \| `"off"` \| `"enforce"`

Defined in: [src/core/agent/types.ts:946](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L946)

Check a tool's rows against the columns it declared (9.78.0) — the write
seam's COLUMN-TYPE CONTRACT. **Default `'off'`.**

THE RECORDED FAILURES, three of them, all one shape — a number became
something else and nothing noticed at the seam. A mapping report wrote
`str(m.get("logical_unit_number") or "")`, so LUN 0 — falsy — was stored
as an EMPTY STRING on 2,094 mappings, and a host group missing the LUN an
initiator probes first was indistinguishable from one that had it. A
capacity view rendered an 8 MiB disk as `0.0 GB`, which reads as NO DISK
during a live incident. And a whole family of tools returned their
numbers as quoted strings (`"1240"`), which silently blanked every chart,
because nothing downstream could tell a measure from a label.

The library already lets a tool declare what its result IS
(`Tool.resultKind`). This dial reads the sibling declaration —
`Tool.resultColumns`, what the result CONTAINS — and checks the rows
against it at the moment the tool answers.

THE THREE WORDS, and they are `toolArgsValidation`'s own:

  • `'off'` (default) — nothing measured. Byte-identical to every release
    before this existed.
  • `'warn'` — findings are filed on
    `agentfootprint.integrity.context_error` and the model reads the rows
    EXACTLY as the tool returned them. Nothing is blocked, changed or
    retried.
  • `'enforce'` — the rows are REFUSED and the model reads a teaching
    sentence naming the column, what it declared, what arrived and how
    many rows — the `resultCeiling` idiom, not a thrown stack trace. The
    refusal is the whole payload, on every channel.

The words are borrowed rather than invented deliberately: this is the
MIRROR of `toolArgsValidation` — that boundary validates the arguments
going IN against the tool's declared `inputSchema`, this one validates
the rows coming OUT against the tool's declared `resultColumns`. Two
validators at one seam that graded themselves in different vocabularies
would be a worse defect than either could catch.

TWO FINDINGS, because the field bug turned on the difference:
`column-type-mismatch` (the column is there and holds the wrong thing)
and `missing-column` (the declared column is in none of the rows). They
send a person to two different files.

THE CEILING: this judges TYPE, never MEANING. It sees that a column
declared `number` holds a string; it can never see that the string should
have been `0`, or that `0.0` should have been `0.0078` — so the `0.0 GB`
failure above passes it cleanly. The bound ships as `COLUMN_TYPE_CEILING`
and is quoted verbatim into every finding.

WHAT IT REFUSES TO JUDGE: a result is read only when it is an ARRAY OF
PLAIN OBJECTS with at least one row. Prose, a `null`, a bespoke
`{ rows: [...] }` wrapper, a claim ticket — and the ZERO-ROW result,
which has no columns to be wrong about and belongs to `empty-lookup`
next door — all file an explicit `not-applicable` row and NO finding.

TWO HALVES ARM IT: this dial AND at least one tool declaring
`resultColumns`. Absent, the run is byte-identical; the one visible
difference is the registered `column-type-mismatch` / `missing-column`
rows in the disposition report, filed `not-applicable` — the family's
law, not an exception to it.

***

### citations?

> `readonly` `optional` **citations?**: `ProseCitationOptions`

Defined in: [src/core/agent/types/observation.ts:17](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/observation.ts#L17)

Offer citations in prose on adapters that can prove which tool bodies were submitted.

#### Inherited from

`AgentObservationOptions.citations`

***

### commitValues?

> `readonly` `optional` **commitValues?**: `CommitValuesMode`

Defined in: [src/core/agent/types/observation.ts:31](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/observation.ts#L31)

Commit-log value encoding (#13c-B) — forwarded to the internal
executor as `{ commitValues }`. Agent default is **`'delta'`**: a
stage whose net change to a tracked array is "the old array plus a
tail" (the agent's `history` every iteration) records ONLY the tail
(`append` verb); key removals record a `delete` verb. LOSSLESS — any
step's full value reconstructs by replay (`commitValueAt` from
`foottrace`), which is why this is safe for audit trails.
Retained commit-log memory becomes linear instead of quadratic.
Set `'full'` for footprintjs's default encoding (every changed key
stores its full final value) if a downstream consumer reads
`bundle.overwrite[key]` as the complete value.

#### Inherited from

`AgentObservationOptions.commitValues`

***

### contextBudget?

> `readonly` `optional` **contextBudget?**: `object`

Defined in: [src/core/agent/types.ts:104](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L104)

Per-slot context budgets, in characters (8.11.0).

Each of the three context slots warns — and emits
`agentfootprint.context.budget_pressure` — when what it composed for an
iteration exceeds its budget. **Nothing is ever truncated:** the full
content still reaches the LLM. The budget is a signal that the slot is
growing past what you expected, not a limiter.

Defaults: `systemPrompt` 4000, `messages` 10000, `tools` 2000. The keys
are the three slots the context model already names
(`ContextSlot = 'system-prompt' | 'messages' | 'tools'`), so the option
and the event it produces speak one vocabulary.

Before 8.11.0 these caps existed but no public door reached them, and the
over-budget warning told you to "raise budgetCap" — a knob nothing could
set. Raising a budget is the right answer when the slot is legitimately
that big (a long conversation easily passes the 10000-character messages
default); trimming is the right answer when it isn't.

#### messages?

> `readonly` `optional` **messages?**: `number`

#### systemPrompt?

> `readonly` `optional` **systemPrompt?**: `number`

#### tools?

> `readonly` `optional` **tools?**: `number`

#### Example

```ts
Give a long-running support agent more room for history
  Agent.create({ provider, model, contextBudget: { messages: 40_000 } })
```

***

### costBudget?

> `readonly` `optional` **costBudget?**: `number` \| \{ `onExceed`: `"halt"` \| `"warn"`; `usd`: `number`; \}

Defined in: [src/core/agent/types.ts:80](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L80)

Cumulative USD cap for one run. Requires a `pricingTable` — the budget is
money and only a pricing table turns tokens into money (refused at build
otherwise since 8.13.0).

A bare number WARNS: `agentfootprint.cost.limit_hit` fires once with
`action: 'warn'` and the run carries on. That is what this option has
always done, and it stays exactly that.

`{ usd, onExceed: 'halt' }` makes it a stop. The loop ends at the next
iteration boundary — the same boundary `maxIterations` uses — so a call
already in flight completes, is billed and is recorded; nothing is
abandoned mid-request. The run returns the answer it has (possibly `''`)
and `agent.stoppedEarly()` says why.

#### Example

```ts
Agent.create({ provider, model, pricingTable, costBudget: 0.50 })           // warns
Agent.create({ provider, model, pricingTable,
               costBudget: { usd: 0.50, onExceed: 'halt' } })               // stops
```

***

### credentials?

> `readonly` `optional` **credentials?**: `CredentialProvider`

Defined in: [src/core/agent/types.ts:576](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L576)

Credential provider for downstream OAuth (declare-and-push). When set, a
tool that declares `needs: { credential }` has it resolved BEFORE `execute`
and injected as `ctx.credential`; tools can also pull via `ctx.credentials`.
From `agentfootprint/security` (`agentCoreIdentity({ region })`,
`staticTokens({ ... })`, or any `CredentialProvider`).

***

### decisionLedger?

> `readonly` `optional` **decisionLedger?**: [`DecisionLedger`](/docs/api/interfaces/DecisionLedger)

Defined in: [src/core/agent/types.ts:594](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L594)

Where this agent records the consent requests that have been answered, so
one decision runs one call — a check-in's or a middleware ask's, approved
or declined. A resume that presents a decision for a request already in
the ledger is refused (`ResumeDecisionError`, `'already-answered'`) and the
tool does not run. A saved pause for a missing detail or a sign-in is used once, too.

"Once" holds per ledger. Default: one in-memory ledger per process, shared
by every agent that names none — a server that builds an agent per
request, or a pool that rebuilds an evicted instance, still answers each
request once. It does not outlive the process or reach another one: when
more than one process (or a restart) can resume the same paused run, pass
every agent that can resume it one ledger backed by a store they all
share, whose `spend` is atomic per id. A ledger of the agent's own — even
a fresh `inMemoryDecisionLedger()` — makes "once" hold for that ledger
alone.

***

### externalGrounds?

> `readonly` `optional` **externalGrounds?**: [`ExternalGroundsProvider`](/docs/api/type-aliases/ExternalGroundsProvider)

Defined in: [src/core/agent/types.ts:768](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L768)

App-verified ground for the choice-seam integrity check (9.72.0).

The `unsupported-argument` check judges every armed tool call's
identifier-like arguments against what the RUN served the model. Some
ground the run never serves: a person clicked a row in the app's data
panel, the app VERIFIED the clicked cells against the artifact the panel
renders, and the model was told to act on that selection. An identifier
the model takes from a verified selection is not fabricated — this door
is how the app says so.

Register a provider that yields the currently-verified entries, each a
`{ value, source }` pair — `source` is a short label for where the value
came from (e.g. `'viewer-selection'`). The provider is consulted once per
LLM response that contains an armed call, so entries may change between
turns as the person's selection does. Entries join the grounded corpus:
a value they contain files no finding, and each excusal is put on the
record as `agentfootprint.integrity.external_ground_used`, carrying the
`source` label of the entry that excused it.

DECLARED, NEVER AMBIENT — this option is the only door; there is no
global registry to mutate. Absent, or a provider that yields nothing,
is byte-identical to today. A provider that throws or returns garbage
contributes nothing and never aborts the run.

HONESTY NOTE, because this is an assertion door: the library records
what the app asserts — verifying the assertion (against the artifact,
the click, whatever the app's ground truth is) is the APP's duty, done
before the entry is yielded. The `source` label travels with every
excusal precisely so a reader can audit that chain instead of having to
trust it.

***

### findings?

> `readonly` `optional` **findings?**: `object`

Defined in: [src/core/agent/types.ts:258](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L258)

The findings ledger (9.101.0) — set by `.findings()` on the builder and
by nothing else. When present, every SERVED tool schema gains the
reserved optional `_findings` property (`withFindingsArgument`), the
model's `_findings.basis` / `_findings.previous` declarations are peeled
off each call's arguments (`splitFindings`) and filed as rows in
`AgentState.findingsLedger` by `recordFindings`. An agent without this
option is byte-identical to one built before the ledger existed: no
decoration, no peel, no key, no piece, no event.

Each armed call appends request-only findings DATA after history. `serve`
controls wire-only collapse. The default keeps fact, open and undeclared
results; `ledger-only` also collapses facts. Both modes collapse results
declared noise or ruled out and preserve the original history.
`keepLedgerFacts` is the ceiling of fact turns the WINDOW holds under
standing-aware eviction (9.102.0) — the same dial as
[AgentOptions.keepLedgerFacts](/docs/api/interfaces/AgentOptions#keepledgerfacts), which says why and what it costs;
this door wins when both are given, so ONE resolved value reaches the
window stage (`Agent` resolves it once, at build) and is spent there:
`stages/window.ts · buildWindowStage` admits up to that many
`'ledger-fact'` pins (`turns.ts · admitPins`) and files the hold on
`WindowRecord.ledgerFacts`.

`answerAsk: 'quote-facts'` adds a sentence to the findings instruction
and records `AgentState.findingsAnswerAsk`. Older recordings can use it
to replay `FINDINGS_ANSWER_ASK` in the earlier system piece. `'none'` is
the default and adds neither the sentence nor the recorded key.

`judge` (9.104.0) arms a SECOND SOURCE: a calibrated `Classifier`
(`agentfootprint/classify`) asked, after every tool result lands and
before the next model call, what that result is worth for the
proposition the model declared on the call — or for the user's
question when none was declared. Its answer is filed as a `JudgmentRow`
(standing, the whole distribution, confidence, the provider's model
string, usage, latency) beside the model's own `StandingRow`, never
merged with it and never served in its place in this release (policy A:
the model's own standing is what the answer turn reads); a failed call
files a `JudgmentErrorRow`, never a guessed standing, and the run
continues. One classifier call per tool result — the cost is on the
record. Without `judge` not one line of this runs.

#### answerAsk?

> `readonly` `optional` **answerAsk?**: `"none"` \| `"quote-facts"`

Whether to append the quote-facts sentence to the findings instruction.
 `'none'` is the default; `'quote-facts'` records the choice.

#### argumentSources?

> `readonly` `optional` **argumentSources?**: `boolean`

DECLARED SOURCES (honesty layer 2) — the model says where each argument
value of a ruled call came from, in `_findings.from` (the person's words
as a `quote`, a result's `id`, an earlier answer, the app, or
`'assumed'`), and the library CHECKS each claim before the batch runs
(`arguments/checks.ts` · `checkSource`) and files the verdict on the
call's argument rows. Under an `ask` rule, a present value the checks do
not trace to a source is asked of the person. Requires the inputs layer
(a registered tool that declares `askOrAssume`, or `.inputsLayer()`) —
refused at build without it. Without the ledger:
`inputsLayer: { argumentSources: true }`. Default off: no `from`
property, no check, byte-identical.

#### judge?

> `readonly` `optional` **judge?**: `Classifier`

A calibrated classifier judging every tool result as a second source
 (`JudgmentRow`), never served in the model's place. Default none.

#### keepLedgerFacts?

> `readonly` `optional` **keepLedgerFacts?**: `number` \| `false`

The ceiling of fact turns the window holds beyond `keepRecentTurns`, or
 `false` (= `0`) for no hold — the same dial as
 [AgentOptions.keepLedgerFacts](/docs/api/interfaces/AgentOptions#keepledgerfacts); this door wins when both are
 given. Default 4 under `.findings()` with a window strategy.

#### maxContextBytes?

> `readonly` `optional` **maxContextBytes?**: `number`

Hard UTF-8 byte ceiling for the request-only findings DATA frame.
Whole entries are omitted with counts; identifiers are never clipped.
Default 16384; valid integers 1024–262144.

#### serve?

> `readonly` `optional` **serve?**: `"ledger-and-facts"` \| `"ledger-only"`

What the model is served from the ledger: the default keeps fact results
 verbatim beside the DATA; `'ledger-only'` collapses them too (bench-gated).

***

### groupTranslator?

> `readonly` `optional` **groupTranslator?**: [`GroupTranslator`](/docs/api/interfaces/GroupTranslator)\<`unknown`\>

Defined in: [src/core/agent/types.ts:1072](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L1072)

Optional per-COMPOSITION translator (UI-agnostic). See
`core/translator.ts`. When attached, `agent.getUIGroup()` invokes
it with the Agent's `GroupMetadata` (kind `'Agent'`, id, name,
empty `members[]`, plus `extra.slots` and `extra.toolNames`).
Tools are not `Runner` instances (they're function executors)
so they're conveyed by name in `extra`, not as group members.
Returns `undefined` when omitted.

***

### hostEndedTurns?

> `readonly` `optional` **hostEndedTurns?**: `boolean`

Defined in: [src/core/agent/types/hostTurn.ts:3](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/hostTurn.ts#L3)

Enable host-ended turns and record reply authorship. Defaults to false.

#### Inherited from

`HostTurnOptions.hostEndedTurns`

***

### id?

> `readonly` `optional` **id?**: `string`

Defined in: [src/core/agent/types.ts:40](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L40)

Stable id used for topology + events. Default: 'agent'.

***

### inputsLayer?

> `readonly` `optional` **inputsLayer?**: `boolean` \| `InputsLayerOptions`

Defined in: [src/core/agent/types.ts:155](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L155)

THE INPUTS LAYER (honesty layer 2) — mount `sf-inputs` between the LLM
call and Route even when no REGISTERED tool declares `askOrAssume`. A
registered ruled tool arms the layer by itself; this option is for ruled
tools a `ToolProvider` serves, which the build cannot see — without it,
their calls are refused rather than run unruled (fail closed).

`{ argumentSources: true }` also arms DECLARED SOURCES without the
findings ledger: each ruled tool's served schema carries the reserved
`_findings` argument with `from` alone (where each argument value came
from — the person's words as a `quote`, a result's `id`, an earlier
answer, the app, or `'assumed'`), the layer checks each claim before the
batch runs, and under an `ask` rule a value the checks do not trace is
asked of the person — the same checks and rows as
`findings({ argumentSources: true })`, without the ledger's schema on
every tool. Any other value is refused at construction.

Prefer the builder's `.inputsLayer()`. Absent → the chart is byte-identical.

***

### integrityPosture?

> `readonly` `optional` **integrityPosture?**: `"observe"` \| `"dev"`

Defined in: [src/core/agent/types.ts:735](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L735)

How loud the Context Integrity checkers are about their OWN health
(9.60.0). Default `'observe'`.

Every run keeps a disposition ledger — one row per applicable check,
counting checked-pass / checked-fail / not-applicable / unreachable —
and files it once at the run boundary as
`agentfootprint.integrity.disposition` (listener-gated, like every
typed event). `'dev'` adds the two liveness theorems: a canary at run
start proves each check's pure function can still catch its own
synthetic defect, and a run whose registered checkers demonstrably
never ran fails with `CheckerDeadError` instead of returning a green
answer — because a green report from a check that never ran is
decoration, and two shipped checks in this codebase decayed exactly
that way.

***

### keepLastToolResults?

> `readonly` `optional` **keepLastToolResults?**: `number` \| `false`

Defined in: [src/core/agent/types.ts:687](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L687)

How many tools' most recent results the window keeps beyond
`keepRecentTurns` (9.57.0). **On by default, at 2.** Only meaningful
beside `.window(...)` / `.compaction(...)`; an agent with no window
strategy never builds the stage and pays nothing either way.

The failure it addresses is measured, not imagined. An agent drove a
screen through tools; one tool result carried the only list of valid ids.
Under a small window that result left after about two iterations — while
the 9.55.0 anchor kept the REQUEST, so the model still knew what it had
been asked to do and no longer had what it needed to do it. It assembled
a plausible id out of an entity name it remembered, was refused, and
spent actions on it. In one archived run the final answer to the person
named a host that appears in no tool result at all.

So for each tool that has spoken since the request, the window keeps that
tool's MOST RECENT result — at most this many beyond the recent-turns
window — until the agent calls that tool again or the person asks
something new. One pin per tool name, superseded on the next call, so it
cannot accumulate past your tool roster; a parallel batch is one turn and
costs one slot; and a pin that has provably blocked two consecutive
boundaries stands down ON THE RECORD rather than let a window grow.

What it costs, and how to see it: `WindowRecord.observations` names every
turn the pin held and its exact character count, so the window's size
without the pin is computable from the record. What it gets wrong is
documented rather than buried — the pin is CONTENT-BLIND (a tool's last
result may be a one-word acknowledgement while the load-bearing one was
the call before), and under `summarizeOldest` a pinned turn stays raw
while everything around it is folded.

Set `false` (or `0`) to switch it off — no pins, no `observations` key,
and the window behaves exactly as it did in 9.56.0.

***

### keepLedgerFacts?

> `readonly` `optional` **keepLedgerFacts?**: `number` \| `false`

Defined in: [src/core/agent/types.ts:718](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L718)

The ceiling of fact turns the window HOLDS under the findings ledger
(9.102.0) — `keepLastToolResults`'s content-aware sibling. Read only when
`.findings()` and a window strategy are BOTH configured: an agent missing
either pays nothing and hands the window stage exactly the deps it
always did (no ledger → nothing to hold from; no window → no stage).

WHY. The last-tool-result pin is CONTENT-BLIND: it keeps a tool's most
recent result, which may be a one-word acknowledgement while the
load-bearing one was the call before. The ledger gives the window a
content-aware signal the LIBRARY never infers — the model's own
declaration that a result is a `fact` (`AgentState.findingsLedger`, the
`_findings.previous` standing). A turn the model stood on is held past
`keepRecentTurns`, newest first, up to this many turns, and the refusal
is named on the record; noise, ruled-out, open and undeclared turns
leave oldest-first exactly as they always did. Like the pin, a hold that
has provably blocked two consecutive boundaries stands down ON THE
RECORD rather than let a window grow — a fact hold never exists without
its ceiling and its stand-down.

Default 4 when `.findings()` and a window strategy are both configured.
`false` (or `0`) switches the hold off: no fact pins, and the window
plans exactly as it did before the ledger existed. Also settable as
`findings({ keepLedgerFacts })` — ONE resolved value, the `.findings()`
door winning when both are given. A negative or non-integer value is
refused at build, never mid-run (the `keepLastToolResults` rule). The
resolved value is spent by `stages/window.ts · buildWindowStage`: it is
the ceiling `turns.ts · admitPins` admits `'ledger-fact'` pins up to,
and the `limit` on the record's `ledgerFacts` block.

***

### liveThinkingWithHeldDrafts?

> `readonly` `optional` **liveThinkingWithHeldDrafts?**: `"provider-summary"`

Defined in: [src/core/agent/types/observation.ts:108](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/observation.ts#L108)

Serve provider-classified summary fragments while output policy or answer
validation holds draft answers. Omit to hold all live thinking deltas in
that case. The completed thinking event keeps its existing behavior.
This uses the normal thinking events, run redaction and first-chunk retry
rule. The answer policy still owns draft answer text and final delivery.

#### Inherited from

`AgentObservationOptions.liveThinkingWithHeldDrafts`

***

### maxIterations?

> `readonly` `optional` **maxIterations?**: `number`

Defined in: [src/core/agent/types.ts:45](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L45)

Hard budget on ReAct iterations. Default: 10. Hard cap: 50.

***

### maxTokens?

> `readonly` `optional` **maxTokens?**: `number`

Defined in: [src/core/agent/types.ts:43](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L43)

***

### maxToolResultChars?

> `readonly` `optional` **maxToolResultChars?**: `number`

Defined in: [src/core/agent/types.ts:411](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L411)

The ceiling on ONE tool result, in characters (9.11.0). **Opt-in — there
is no default, and there will not be one.**

Over the cap, the result is REPLACED by a marker that names the tool, the
size, the cap, and the one action that helps — and carries the first
characters of the real answer verbatim:

```json
{ "truncated": true,
  "reason": "orders_export returned 812431 chars, over the 20000-char cap. Narrow the request and call again.",
  "head": "id,customer,total\n1001,…" }
```

The marker IS the result. It is what the model reads on the `role: 'tool'`
message AND what `agentfootprint.stream.tool_end` carries — so a run that
capped a 800KB result does not then ship that same 800KB to an event sink,
and a trace shows the truncation instead of hiding it. `head` gets whatever
the cap has left after the sentence explaining it, so a bigger cap buys a
proportionally bigger head.

**Why no default.** A default would silently modify tool results: a tool
that returns 200KB of rows is doing what somebody wrote it to do, and a
framework that quietly replaced that the first time it ran would be lying
to the app about its own tool. Omitted, results are never measured and
never replaced — byte-identical to every earlier release.

It composes with, and never replaces, what a tool already does: a tool with
its own paging keeps it, `CodeResult.truncated` still means what it means,
and an `onToolResult` middleware that summarizes runs FIRST — the cap
measures what the chain produced. It is the last-resort net, not the plan.
When big tool DATA is the norm rather than the accident, the answer is the
`CodeRunner` port ("summarize prose, compute data"), not a bigger cap.

Refused at construction for a non-positive or non-integer value: `0` is not
"off" — omitting the option is.

#### Example

```ts
a support agent whose search tool can return a whole knowledge base
  Agent.create({ provider, model, maxToolResultChars: 20_000 })
```

***

### model

> `readonly` **model**: `string`

Defined in: [src/core/agent/types.ts:41](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L41)

***

### name?

> `readonly` `optional` **name?**: `string`

Defined in: [src/core/agent/types.ts:38](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L38)

Human-friendly name shown in events/metrics. Default: 'Agent'.

***

### noticeEmptyLookups?

> `readonly` `optional` **noticeEmptyLookups?**: `boolean`

Defined in: [src/core/agent/types.ts:817](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L817)

Notice when a lookup for a value THIS RUN PRODUCED comes back empty
(9.77.0) — the write seam's `empty-lookup` advisory. **Default off.**

The recorded failure: a triage agent's reverse-lookup tool filtered a
column before a pivot, so the column did not exist yet and every reverse
lookup returned an empty result — for every identifier, always. The tool
answered successfully with an empty list, and the agent reported in a
table, with confidence, that the device was logged in to no port on any
collected switch, advising a check of the physical cabling. The device was
logged in the whole time. Nothing noticed, because an empty result from a
broken filter is byte-identical to an empty result from a genuine absence.

What the library CAN see is the pair: the identifier came out of an
earlier tool result in this run — from a tool named in the consumer's
`Tool.argumentsFrom` — and the lookup keyed on it came back with nothing.
Turn this on and each such pair files one `advisory` finding on
`agentfootprint.integrity.context_error`, naming the value, the producing
tool, the consuming tool and the call id.

THE CEILING, and it is why this never accuses: an empty result can be
perfectly true — the thing may exist and simply have nothing to show
right now — so this is a place to look, never a verdict that anything is
wrong. The SAME advisory is filed for a true absence and for a lookup that
could never have matched, because nothing in this library can tell them
apart. Every finding carries the ceiling sentence in its own message.

WHAT IT JUDGES, and what it refuses to. A result is read only when the
library can COUNT it: an array (zero rows is zero rows) or the `absent()`
envelope. A prose sentence, a bespoke `{ rows: [] }` wrapper, a `null`, a
placement claim ticket — nothing in there is countable, so the encounter
files a `not-applicable` row and NO finding. That row is the point: a
check that silently skipped what it could not read would be the
decoration the disposition ledger exists to make impossible.

TWO HALVES ARM IT: this dial AND at least one tool declaring
`argumentsFrom`. The declaration alone is deliberately not enough — it
already arms `dangling-reference` and `unsupported-argument`, and an
advisory that armed itself off a declaration made for something else would
not be opt-in. Absent, the run is byte-identical: no finding, no event,
nothing on the wire changes. The one visible difference is the registered
`empty-lookup` row in the disposition report, filed `not-applicable` —
which is the family's law, not an exception to it: registered-but-unarmed
is a ROW, never silence.

Nothing is ever blocked, retried or rewritten; the model reads exactly the
result the tool returned.

***

### noticePriorTurnEvidence?

> `readonly` `optional` **noticePriorTurnEvidence?**: `boolean`

Defined in: [src/core/agent/types.ts:883](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L883)

Notice when the final answer's values were ALL read before this turn
(9.83.0) — the claim seam's `prior-turn-evidence` advisory. **Default
off.**

The recorded failure: an agent answered a data question with ZERO tool
calls, and the evidence gate approved it — "all 7 values in the answer
were found in what the tools returned". They were: in an inventory result
fetched four turns earlier for a different question. The user had asked
about array performance; the answer recommended enabling a collector that
had been running for months. Two turns did it back to back. The gate
measures GROUNDEDNESS and had no notion of WHEN a value was grounded —
while SAYING it did: both of its sentences claimed the flagged values
"appear in no tool result from this turn", a boundary the index never
honoured. 9.83.0 narrowed those sentences to what the gate really reaches
and made the boundary measurable here instead.

What the library CAN see, once every indexed form carries the turn that
served it, is that every value the answer states was last served BEFORE
the turn being answered — and that this turn contributed none of them.
Turn this on and each such answer files one `advisory` finding on
`agentfootprint.integrity.context_error`, naming the count, the newest
turn they came from, how far back that is, and how many tool results this
turn served (`0` is the sharp case: an answer assembled entirely from the
conversation).

THE CEILING, and it is why this never accuses: an answer that legitimately
refers back to an earlier result is indistinguishable, by evidence alone,
from one that has gone stale. This reports WHERE the values came from,
never whether they were still the ones the reader wanted. The same
advisory is filed for the honest follow-up and the stale answer, because
nothing in this library can tell them apart. Every finding carries the
ceiling sentence (`PRIOR_TURN_EVIDENCE_CEILING`) in its own message.

WHAT IT CAN SEE, and it is narrower than "the conversation": the evidence
corpus is `scope.history` as it stands at judgement, which on an agent
with `.window()` / `.compaction()` / `tokenBudget` is the LIVE WINDOW. So
the turn ordinals count the turns the run can still see and the distance
is a FLOOR (the boundary itself is exact — the current request is
un-droppable). And a value that reached the model through `.memory()`
recall or RAG is exempt from grounding altogether, so it is invisible
here: this can under-report, never over-report.

WHAT KEEPS AN HONEST FOLLOW-UP QUIET. ONE grounded value from this turn's
own results is enough to file nothing — the claim being tested is that
EVERY value came from earlier, and one that did not falsifies it. A
follow-up that calls a tool usually gets that for free: a lookup keyed on
an earlier identifier echoes the identifier back in its own result, so the
value is re-served this turn. The evidence corpus is deliberately NOT
narrowed to this turn — "and what about that disk?" leans on the previous
turn's rows legitimately, and flagging those would make the gate cry wolf
until somebody switched it off.

TWO HALVES ARM IT: this dial AND `.namesAndNumbersFromEvidence()`. The
gate is not a policy companion here — it owns the extractor that decides
which tokens in an answer are DATA at all, so without it there is nothing
whose provenance could be read. Absent, the run is byte-identical: no
finding, no event, no branch changes, and the posture decides exactly what
it always decided. The one visible difference is the registered
`prior-turn-evidence` row in the disposition report, filed
`not-applicable` — registered-but-unarmed is a ROW, never silence.

It REPORTS. Whether an answer is advised or refused stays the evidence
gate's `posture`; nothing here blocks, revises or rewrites anything.

***

### observerDelivery?

> `readonly` `optional` **observerDelivery?**: `"inline"` \| `"deferred"`

Defined in: [src/core/agent/types/observation.ts:94](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/observation.ts#L94)

Observer delivery tier (RFC-001 Block 10). Default `'inline'` —
byte-identical to every prior release: the Agent's bridge recorders
(and your `.watch()` attachments) run synchronously inside the
producing statement, so a slow `agent.on()` listener taxes every
stage of every iteration.

`'deferred'` moves observation off the hot path: every observer event
is captured into footprintjs's bounded queue (≈ microseconds) and
delivered at the next microtask checkpoint — "one beat behind", with
listener work overlapping the LLM/tool await windows instead of
serializing with the loop. Same events, same payloads, same order;
only the timing meta (`wallClockMs` / `runOffsetMs`) reflects the
later delivery. Terminal boundaries (run resolve, reject, pause)
drain the queue synchronously BEFORE control returns, so crash
reports / checkpoints always carry the complete record.

Exception kept inline for correctness: the causal-evidence harvest
recorder (mounted with CAUSAL memories) — the memory write stage
reads its accumulators MID-run, so it cannot run one beat behind.

Per-recorder override: a consumer recorder that declares its own
`delivery` field keeps it — the agent-level option is the default
tier for recorders that don't declare one.

For serverless / graceful shutdown, settle async listener work with
`await agent.drainObservers({ timeoutMs })` before the process exits.
Queue stats surface on `agent.getLastSnapshot()?.observerStats`.

#### Inherited from

`AgentObservationOptions.observerDelivery`

***

### observerDeliveryOptions?

> `readonly` `optional` **observerDeliveryOptions?**: [`ObserverDeliveryOptions`](/docs/api/type-aliases/ObserverDeliveryOptions)

Defined in: [src/core/agent/types/observation.ts:100](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/observation.ts#L100)

Queue dials for `observerDelivery: 'deferred'` — see
`ObserverDeliveryOptions`. Throws at construction when set without
`observerDelivery: 'deferred'` (no silently-ignored combinations).

#### Inherited from

`AgentObservationOptions.observerDeliveryOptions`

***

### onAuthorizationRequired?

> `readonly` `optional` **onAuthorizationRequired?**: `AuthorizationRequiredMode`

Defined in: [src/core/agent/types.ts:1027](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L1027)

What the run does when a tool's DECLARED credential (`needs: { credential }`)
comes back `authorization-required` — a person has to click a consent link
before the tool can run. Default **`'pause'`** (8.6.0).

- `'pause'` — the run stops: `agent.run()` returns a pause outcome with
  `pauseData.authorization` (`{ service, sessionId, authorizationUrl }`), a `standingAgent`
  answers **202** with `{ awaiting }`, and the model is never told. `agent.resume(checkpoint)`
  re-resolves the credential and runs the waiting tool; before the person has signed in it
  runs nothing and returns the same question with a new URL. `{ approved: false }` as the
  answer is a "no": the tool does not run, and the model reads that they declined.
- `'tell-model'` — the model reads a refusal naming the service (never the
  URL) and may route around the block. The turn still cannot report a clean
  completion: `agent.run()` raises `CredentialConsentRequiredError`, which
  carries the URL to the caller. So does a flow the agent is a step of,
  before its next step runs.

In BOTH modes the authorization URL stays out of the conversation, the
snapshot, the narrative, the typed event stream and any recording. It is a
bearer capability carrying a session-correlating `state` parameter; before
8.6.0 it was interpolated into the tool result and copied into all of them.

***

### ontology?

> `readonly` `optional` **ontology?**: `Ontology`

Defined in: [src/core/agent/types.ts:361](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L361)

The declared ontology (9.106.0) — set by `.ontology(map)` on the builder
and by nothing else; the value is what `defineOntology` returned
(`agentfootprint/ontology`). A MAP, not a door: it says what each term
IS, how terms RELATE, which SOURCE holds a term and which registered
TOOL reads it from there — and it never provides a way to get data.
Nothing is executed or fetched through it and the library infers
nothing from it.

At build every tool name a node's `via` names is checked against the
agent's tool registry (a name no registry carries is refused, naming the
ontology and the tool). At run `seed` writes the whole spec ONCE as the
run constant `AgentState.ontology`; every model call is served ONE
request-only system piece composed from that key
(`ontology/serve.ts · ontologyPiece` — a header quoting the context
contract's `domainDefinitions`, `limitations` and `evidenceRefs`
meanings, then the nodes, the sources, which node is held where and
read by which tool, the relations, and the nodes with no declared
source as `known, not held here`), joined after the recovery piece. The
receipt hashes it and `servedAt` rebuilds it byte-equal
by `servedAt`; and `agentfootprint.ontology.served` fires per call with
identities and counts only. The ask the model reads is the always-on
instruction `ONTOLOGY_INSTRUCTION`. An agent without this option is
byte-identical to one built before it existed: no key, no piece, no
instruction, no event.

***

### ontologyAsk?

> `readonly` `optional` **ontologyAsk?**: `OntologyAsk`

Defined in: [src/core/agent/types.ts:370](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L370)

What the model is asked to DO with the served map (9.107.0) — the option
form of `.ontology(map, { ask })`. `'use-the-map'` (the default when a
map is declared) registers `ONTOLOGY_INSTRUCTION`; `'none'` serves the
map as data and registers no ask of the library's, for an application
that writes its own through `.instruction()`. Meaningless without
`ontology`, and refused then.

***

### permissionChecker?

> `readonly` `optional` **permissionChecker?**: [`PermissionChecker`](/docs/api/interfaces/PermissionChecker)

Defined in: [src/core/agent/types.ts:117](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L117)

Permission adapter. When set, the Agent calls `permissionChecker.check({capability:
'tool_call', ...})` BEFORE every `tool.execute()` — the model's calls and the calls a
tool makes through `ctx.tools`, each under its own id. Emits `agentfootprint.permission.check`
with the decision. On `deny`, the tool is skipped: a model call's result is a synthetic
denial string, an inner call is refused to the tool that made it; a `halt` also ends the
run (an inner call's, once its outer call settles). On `allow` / `gate_open`, it runs.

***

### pricingTable?

> `readonly` `optional` **pricingTable?**: [`PricingTable`](/docs/api/interfaces/PricingTable)

Defined in: [src/core/agent/types.ts:51](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L51)

Pricing adapter. When set, Agent emits `agentfootprint.cost.tick`
after every LLM response (once per ReAct iteration) with per-call
and cumulative USD. Run-scoped — the cumulative resets each `.run()`.

***

### provider

> `readonly` **provider**: [`LLMProvider`](/docs/api/interfaces/LLMProvider)

Defined in: [src/core/agent/types.ts:36](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L36)

***

### reactMode?

> `readonly` `optional` **reactMode?**: `"dynamic-whole-pass"` \| `"classic"` \| `"dynamic"` \| `"dynamic-grouped"`

Defined in: [src/core/agent/types.ts:1108](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L1108)

How the ReAct loop behaves — a single setting with three honest choices.
Default `'dynamic'`. (Merged in 6.0.0 from the old `reactMode` +
`reactStructure` pair, which had a silently-ignored combination.)

`'dynamic'` (default) — every iteration re-runs the InjectionEngine and
all three slots (system-prompt ‖ messages ‖ tools), because which
injections are active can change per turn (a skill activates, a rule
fires, a tool-return triggers something). The right shape when the agent
uses skills, rule/on-tool-return triggers, or any per-turn context
steering. Flat chart shape.

`'classic'` — textbook ReAct: context is engineered ONCE. The
InjectionEngine, system-prompt and tools run a single time up front; the
loop targets only the Messages slot, so each iteration just appends the
new tool result and re-calls the LLM. Use when the system prompt and tool
set are FIXED for the whole run (the common case). Flat chart shape — the
chart reads honestly: `ToolCalls → Messages` loops, static slots outside.
CAVEAT: because static slots are cached after turn 1, do NOT use `'classic'`
with skills or dynamic-trigger injections — a mid-run activation would not
surface into the cached system-prompt/tools. Use `'dynamic'` for those.

`'dynamic-grouped'` — same semantics as `'dynamic'`, but the whole LLM turn
(injection engine + 3 slots + cache + call + thinking) is wrapped in a
single `sf-llm-call` SUBFLOW — the same boundary the `LLMCall` primitive
produces. Lens (and any explainable-ui consumer) renders it as an LLM group
with its slots inside, with zero bespoke collapsing. Behaviour is identical
to `'dynamic'`; only the chart's nesting differs. (Grouping is dynamic-only:
it re-seeds context every turn by design, so there is no classic-grouped.)

'dynamic-whole-pass' (experimental) nests each complete pass, including
routing and tool work, in sf-react-pass. It preserves the prior declared
injection buckets across passes and requires matching checkpoints. A pass
can increase total storage and does not relax viewer or reader limits.

***

### readSkillDescription?

> `readonly` `optional` **readSkillDescription?**: `"compact"` \| `"stable"`

Defined in: [src/core/agent/types/skillContext.ts:44](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/skillContext.ts#L44)

Choose the `read_skill` description. Omit for the detailed cursor and
reachability guidance. Both options preserve permissions, switching,
skill loading, scoped tools and decision tree guidance.

- `'compact'` shows only role-visible ids outside turn-start menus.
- `'stable'` lists role-visible ids and summaries in registration order.
  A full menu without a ranking reuses that directory. Ranked or partial
  menus still describe the candidates. The automatic routing hint becomes
  a standing, cacheable instruction. Custom hints keep their own rules.

#### Inherited from

`AgentSkillContextOptions.readSkillDescription`

***

### readTracking?

> `readonly` `optional` **readTracking?**: `RetentionPolicy`

Defined in: [src/core/agent/types.ts:451](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L451)

Read-tracking policy for the snapshot's per-stage read view
(footprintjs `StageSnapshot.stageReads`) — the observability-cost
lever for LONG runs. Forwarded to the Agent's internal
`FlowChartExecutor` as `{ readTracking }`.

- `'summary'` (Agent default) — each tracked read records a cheap
  `ReadSummaryMarker` (type + size proxy + short preview) instead of
  a `structuredClone` of the value. Measured at N=200 full-feature
  iterations, `'full'` clones ~18MB of read values that nothing in
  the agentfootprint/lens/explainable-ui stack consumes.
- `'full'` — footprintjs's own default: every tracked read clones the
  value into `stageReads`. Set explicitly if you inspect
  `agent.getSnapshot()` read VALUES (not just keys/shapes).
- `'off'` — reads are not recorded; `stageReads` is absent.

Narrative, recorder events (`onRead` payloads), and commit history are
IDENTICAL in every mode — the policy scopes ONLY the snapshot's
`stageReads` payload. Note the Agent default (`'summary'`) is
deliberately cheaper than footprintjs's (`'full'`); see CHANGELOG
behavior-change callout.

***

### recordGatewayAttempts?

> `readonly` `optional` **recordGatewayAttempts?**: `boolean`

Defined in: [src/core/agent/types/observation.ts:15](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/observation.ts#L15)

Trace each InvokeModelGateway HTTP exchange through the native call stage.
Keeps wrapper retry policy and response decoding unchanged. Default false.

#### Inherited from

`AgentObservationOptions.recordGatewayAttempts`

***

### recordReceipt?

> `readonly` `optional` **recordReceipt?**: `boolean`

Defined in: [src/core/agent/types.ts:566](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L566)

Mint a RECEIPT on every LLM call (9.88.0). **Default ON.**

The receipt is the hashes-and-references record `receiptAt(snapshot, k)`
reads — the second half of `hash(servedAt(k)) === receiptAt(k).hash`. It
carries no prompt bytes. Disabling it avoids one commit-log write per
iteration and a SHA-256 per system piece, message and tool schema.

`false` does not make a run unreadable: `servedAt` still rebuilds every
epoch from the committed pieces. What is lost is the check on that
rebuild — `receiptAt` returns `undefined`, exactly as on a recording made
before this release.

#### Example

```ts
decline the receipt in a bulk eval loop
  Agent.create({ provider, model, recordReceipt: false })
```

***

### recordSystemPrompt?

> `readonly` `optional` **recordSystemPrompt?**: `boolean`

Defined in: [src/core/agent/types.ts:549](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L549)

Record the ASSEMBLED system prompt on every LLM call (9.50.0).
**Opt-in. Default OFF — and the default is a privacy decision.**

When `true`, each `agentfootprint.stream.llm_start` event carries
`systemPromptText`: the joined injection pieces verbatim, exactly as the
provider received them. That is the string today's recordings only
describe (each piece is on the record; the assembled whole is not), so a
debugger no longer has to render "not in this recording" for the one
artifact the model actually read.

WHY OFF BY DEFAULT: the assembled prompt is as sensitive as everything
in it — skill bodies, RAG passages, memory recalls, per-user
instructions — and it can be LARGE, once per iteration. With the dial on,
it rides into every attached recorder, every vendor sink, every
`recordRun` recording and every persisted envelope; treat those artifacts
accordingly. Off (the default), `llm_start` keeps its exact prior bytes —
`systemPromptChars` still reports the length, and the text is honestly
absent rather than summarized.

#### Example

```ts
capture the prompt while debugging context assembly
  Agent.create({ provider, model, recordSystemPrompt: true })
```

***

### recordUsageReceipts?

> `readonly` `optional` **recordUsageReceipts?**: `boolean`

Defined in: [src/core/agent/types.ts:568](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L568)

Include per-attempt reported model usage on each request receipt. Default: false.

***

### redact?

> `readonly` `optional` **redact?**: [`RedactionPolicy`](/docs/api/interfaces/RedactionPolicy)

Defined in: [src/core/agent/types.ts:525](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L525)

Keep named values out of everything this agent RECORDS — a footprintjs
`RedactionPolicy`, handed to the run's executor, so footprintjs's one
redaction rule decides every record the agent retains or serves.

**Covered** (the placeholder where a value was): the commit log, the
snapshot `getLastSnapshot()` serves (the redacted mirror), the narrative,
every typed event — `agent.on(...)`, `recordRun` recordings (plain and
packed), observability strategies (otel, file, audit, console, CloudWatch,
X-Ray, AgentCore), `enable.localObservability` traces, attached
recorders, the deferred-observer tier — bug reports, answer accounts, the
self-explain tools, recordings a host files and serves, and every run the
agent starts on a caller's behalf through a tool (`ctx.redact`).

**Never covered — what the agent computes on or hands back to you:** the
model's input; the answer `run()` returns and the reply a hosted agent
streams; the conversation it continues (`checkpoint()`, `followUp`,
`continueFrom`, a host's session store); the resume checkpoints (a pause's
`checkpoint`, `RunCheckpointError.checkpoint`); and memory, which is what a
later run recalls.

**It selects by NAME, never by content** — footprintjs's law. A key or
pattern masks a STATE key of that name (and everything under it) and, in
every record handed out whole (an event's payload, a pause's question, the
run's input, a thrown error), a key of that name at ANY depth. So a field
like `ssn` inside a tool's arguments is masked wherever the arguments
travel as fields (every event's `args`, the copies the library renders
from them). TEXT has no name: the conversation — the `history` state key,
a tool's result, a sentence quoting a value, the model's words — is kept
out only by naming every key it travels under: `conversationRedaction()`
(`agentfootprint/security`) is the library's own list. The answer the chart RETURNS is a bare string with no name, so the
run's exit payload carries it whatever the policy (a named limit,
`src/redaction/README.md`).

Validated at construction: an unknown field, a non-RegExp pattern, a
frozen global RegExp or a policy that names nothing is refused.

#### Example

```ts
import { conversationRedaction } from 'agentfootprint/security';

Agent.create({
  provider, model,
  redact: conversationRedaction({ patterns: [/ssn|email/i] }),
})
```

***

### repeatedCallNudge?

> `readonly` `optional` **repeatedCallNudge?**: `boolean`

Defined in: [src/core/agent/types.ts:652](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L652)

Tell the model when it has already made this exact call and already got
this exact answer (9.26.0). **On by default.**

When one tool is dispatched with deeply-equal arguments and returns a
byte-identical result for the second time in a turn, one sentence is
appended to that result: *identical call, identical result — calling again
will not change it.* The call still RAN, the result is unchanged beside
the note, and a third identical call is not blocked. It is evidence, not a
gate.

The failure it addresses is measured rather than imagined: a traced run in
which a model called one tool three times with identical arguments after
the backend silently ignored a filter, reading the same rows as a fresh
answer each time. Nothing inside the conversation can see that; the
framework watched all three land.

**A turn that repeats nothing is byte-identical either way** — the same
results, the same events, and the same tracked state down to the key set.
The counters are held run-keyed beside the dispatch loop, never written to
scope: a within-turn tally is not conversation state, and tracked state is
the commit log, the snapshot, the narrative and every recording. Only an
actual repeat is visible, as one sentence on that result and one
`agentfootprint.tools.repeated_call` event.

Set `false` to switch it off — nothing is fingerprinted, no counter is
kept, and even a repeating turn is byte-identical to earlier releases.
Worth doing when a deployment's tools are deliberately polled (an identical
call returning an identical status IS the expected shape while a job runs)
and the note would be noise rather than news.

***

### resultsLayer?

> `readonly` `optional` **resultsLayer?**: `boolean`

Defined in: [src/core/agent/types.ts:166](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L166)

THE RESULTS LAYER (honesty layer 3) — mount `sf-results` at the loop head
even when no REGISTERED tool declares a `ToolPeriod`. A registered tool
with a `ToolPeriod` arms the layer by itself; this option is for tools a
`ToolProvider` serves, which the build cannot see, and for tools that
declare a `period` only on their results — without the layer those
periods are recorded but no verdict is filed (one dev warning per tool
says so). Prefer the builder's `.resultsLayer()`. Absent → the chart is
byte-identical.

***

### skillContext?

> `readonly` `optional` **skillContext?**: `"listed"` \| `"declared"`

Defined in: [src/core/agent/types/skillContext.ts:31](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/skillContext.ts#L31)

How a skill's tools and body reach the model.

- `'listed'`: every skill tool is on the tool list from the first request,
  with a description that does not change; `read_skill`'s description is
  the catalog, frozen for the run; a body `read_skill` loads is that call's
  result, never the system prompt. A call to a scoped skill's tool before
  its skill is loaded is refused and the tool does not run. Loading a skill
  then changes nothing a signed thinking block was written under.
- `'declared'`: each skill's own declarations (`autoActivate`,
  `surfaceMode`), as before this option existed.

Absent (the default): `'listed'` when any provider the agent's calls reach
binds its reasoning to its context, or cannot tell (`thinkingBinding`
answers `bound` or `unknown`: the newest Claude models, an opaque inference
profile); `'declared'` otherwise, which keeps every other provider's
requests byte for byte. The choice is recorded as `skillContext` on the
first `agentfootprint.stream.llm_start` of each run, unless the default
chose `'declared'`.

#### Example

```ts
Agent.create({ provider, model: 'claude-haiku-5-5' }); // listed, by rule
  Agent.create({ provider, model, skillContext: 'declared' }); // stated by the app
```

#### Inherited from

`AgentSkillContextOptions.skillContext`

***

### sourceEvidence?

> `readonly` `optional` **sourceEvidence?**: [`SourceEvidenceOptions`](/docs/api/interfaces/SourceEvidenceOptions)

Defined in: [src/core/agent/types.ts:620](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L620)

Retain declared historical sources in the native store; every later read requires fresh admission.

***

### structureRecorders?

> `readonly` `optional` **structureRecorders?**: readonly `StructureRecorder`[]

Defined in: [src/core/agent/types.ts:1062](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L1062)

Optional build-time recorders threaded into footprintjs's
`flowChart()` factory. Each recorder fires `onStageAdded` once per
node in the Agent's internal chart (Seed, CallLLM, Route, tool
handler, slot mounts, PrepareFinal, BreakFinal), and
`onSubflowMounted` once per mounted subflow. Recorders own their
own accumulators — agentfootprint just threads them through.

Cascade: each slot subflow (system-prompt, messages, tools)
was built earlier with its OWN recorders (or none).
footprintjs does NOT propagate StructureRecorders into mounted
subflows — attach the same recorders to every nested composition
for full coverage.

When omitted, no build-time observation is wired up.

***

### temperature?

> `readonly` `optional` **temperature?**: `number`

Defined in: [src/core/agent/types.ts:42](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L42)

***

### time?

> `readonly` `optional` **time?**: `true` \| [`TimeOptions`](/docs/api/interfaces/TimeOptions)

Defined in: [src/core/agent/types.ts:197](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L197)

THE TIME LAYER'S CLOCK (`time/`) — every run declares its clock: a
zone (the run's `time.zone`, else this fallback; with neither the zone is
unknown — never the server's, never guessed: the person is asked it first)
and a `now` (the run's, else the turn's
start, recorded as a default). Seed files one `clock` row per turn; each
dispatched call files a `call` row with `dispatchedAt`; a resume passing a
different `time` keeps the frozen clock and files `clock-on-resume`; under
`.limitsTravelWithTheAnswer()` the `Period:` lines render in the clock's
zone. `true` arms it with no fallback zone. Prefer the builder's
`.time()`. Absent → nothing is filed, read or rendered differently.

***

### toolArgValidation?

> `readonly` `optional` **toolArgValidation?**: [`ToolArgValidationMode`](/docs/api/type-aliases/ToolArgValidationMode)

Defined in: [src/core/agent/types.ts:135](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L135)

Tool-args validation mode (#9). Default `'enforce'`: LLM-produced args
are validated against the tool's declared `inputSchema` BEFORE dispatch.
On mismatch the tool is NOT executed — the model receives a structured
retry message as the tool result (paths + expected shapes + received
TYPES) and corrects itself on the next iteration. Emits
`agentfootprint.validation.args_invalid`.
`'warn'` emits the event but executes anyway; `'off'` disables.
Validation is an honest JSON-Schema subset (type/required/properties/
items/enum/explicit additionalProperties:false, plus the string SHAPE
keywords pattern/minLength/maxLength) — unsupported keywords are
ignored, never false-rejecting.

A string-shape refusal quotes a CAPPED excerpt of the offending value
and the parameter's own `description`, because "expected string, got
string" cannot be acted on; every other issue still names types only.

***

### toolChoice?

> `readonly` `optional` **toolChoice?**: `object`

Defined in: [src/core/agent/types.ts:327](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L327)

Tool choice by classifier (9.105.0) — a SECOND READING of which tool
answers the current step, beside the model's own call. At every model
call the tools slot asks `classifier` ONE `choice` question over the
tools it is about to serve (the merged wire minus the always-served
doors, each by its own description) and files a `ToolChoiceRow` under
`AgentState.toolChoices` — the provider's ranking, its pick, its
confidence, its cost, and what was actually served — BEFORE the call;
after the reply `callLLM` files a `ToolChoiceOutcomeRow` with the tools
the model called, whether the first agrees with the pick, and any miss.
The model's call is never overridden and nothing is served from the pick
unless `serve` says so.

`serve: 'all'` (the default) is ADVISORY: every call serves the full
wire, byte for byte what it served without the option. `serve: { top: N }`
NARROWS: the slot commits the classifier's top-N plus the doors — the
list the receipt hashes and `servedAt` rebuilds — and serves the full
wire, with the reason on the row, when the classifier failed or scored
fewer than N (`unavailable`), fewer than N + 1 candidates were offered
(`too-few`), the previous call's outcome carried a miss (`after-miss`) or
the call is the out-of-budget wrap-up (`wrap-up`). A model that names a
narrowed-away tool anyway is recorded as a MISS and answered by the
dispatcher's off-wire path exactly as before (`tools.answered_off_wire`);
the next call serves the full wire.

`alwaysServe` names the app's own doors — served on every call whatever
the ranking says, never offered as candidates. `read_skill`,
`list_skills`, `skip_step` and `present` are doors by law.

Requires per-call slot recomposition: `reactMode: 'classic'` is refused
at build (the `.findings()` precedent — the slot runs on turn 1 only there,
so a narrowed list would be served on every later call with no pick).
Without this option not one line of it runs and the record is the one it
always was.

#### alwaysServe?

> `readonly` `optional` **alwaysServe?**: readonly `string`[]

The app's own always-served tool names — never narrowed away, never offered as candidates.

#### classifier

> `readonly` **classifier**: `Classifier`

The classifier asked which tool answers the current step.

#### serve?

> `readonly` `optional` **serve?**: `"all"` \| \{ `top`: `number`; \}

`'all'` (default): advisory only. `{ top: N }`: serve the top-N plus the doors.

***

### toolTeardownTimeoutMs?

> `readonly` `optional` **toolTeardownTimeoutMs?**: `number`

Defined in: [src/core/agent/types.ts:428](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L428)

How long ONE tool teardown may take before the runner stops waiting
(default 5000ms). See `ctx.onTeardown`.

Bounded because teardown sits on the SIGTERM path: an unbounded vendor
`Stop()` turns a container stop into a thirty-second wait for SIGKILL, and
a shutdown that hangs is indistinguishable from one that crashed. When the
budget runs out the cleanup is ABANDONED, not cancelled — there is nothing
to cancel a vendor's in-flight call with — and
`agentfootprint.tools.session_close_failed` fires with
`errorClass: 'ToolTeardownTimeoutError'`, because a session that may still
be live is a fact somebody is paying for.

Raise it for a backend whose `Stop` is genuinely slow; lower it for a
latency-critical shutdown where an abandoned session is the cheaper loss.

***

### turnResourceCatalog?

> `readonly` `optional` **turnResourceCatalog?**: [`TurnResourceCatalog`](/docs/api/interfaces/TurnResourceCatalog)

Defined in: [src/core/agent/types/hostTurn.ts:5](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/hostTurn.ts#L5)

Supply an authorized, turn-start directory to qualified model calls.

#### Inherited from

`HostTurnOptions.turnResourceCatalog`

***

### wrapUpAtMaxIterations?

> `readonly` `optional` **wrapUpAtMaxIterations?**: `boolean`

Defined in: [src/core/agent/types.ts:1004](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L1004)

What a turn does when its ACTION BUDGET runs out mid-task (9.56.0).
Default **on**.

`maxIterations` is a cap on actions, and the model does not know it is
about to be hit. Before this, a turn that reached the cap while the model
was still asking for tools handed back whatever text happened to ride that
last call — which, mid-task, is a fragment: *"The third finding focus is
not settling… Let me check what's on screen now:"*. That sentence went to
the person as if it were the answer, and nothing on the record said the
budget had run out.

With this on, the run spends ONE more LLM call with **the tools withheld**
and this instruction appended, then hands back what comes back:

> *[budget exhausted — the action budget was exhausted before the wrap-up
> call this message opened, so no tools were offered on that call. That
> call was for the final answer, from what the messages above already
> hold: what was completed, what remained undone, and anything the person
> should know.]*

Reworded in 9.86.0. The message lives in `history` and is re-read on every
later call of the turn, so it opens with the registered marker that says
the library wrote it (`WRAP_UP_FRAME_PREFIX` — otherwise a routing rule
and the window's own refusal engine read it as the person's request), and
every clause is a past fact about the call it was written for rather than
a standing instruction. The withholding is unchanged: it happens at
request assembly, not because a sentence asked for it.

That call is exempt from `maxIterations` by design — it cannot loop,
because with no tools on the wire there is nothing for the model to ask
for. It costs one call and it is on the record like any other turn (its
own `iteration_start` / `llm_start` / `cost.tick`).

It rides the ITERATION budget only. A halting `costBudget` keeps today's
behaviour, because there the person capped the MONEY and one more call
would spend past the cap; an action cap says nothing about a call that
takes no action.

The fact is on the record either way — `agent.stoppedEarly()` and
`agentfootprint.agent.budget_exhausted` both say whether the turn was
wrapped up (`action: 'wrapped-up'`) or cut short (`'cut-short'`), so a
dashboard can tell "answered" from "answered after the budget ran out".

**A turn that never runs out of budget is byte-identical either way** —
same calls, same events, same tracked state down to the key set.

Set `false` to keep the pre-9.56.0 behaviour: the turn ends on whatever
the last call produced. Worth doing when a caller renders `stoppedEarly`
itself and would rather not pay for the extra call.

#### Example

```ts
Agent.create({ provider, model, maxIterations: 8 });                     // wraps up
Agent.create({ provider, model, wrapUpAtMaxIterations: false });         // cuts short
```

***

### writeProvenance?

> `readonly` `optional` **writeProvenance?**: [`WriteProvenanceMode`](/docs/api/type-aliases/WriteProvenanceMode)

Defined in: [src/core/agent/types.ts:469](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types.ts#L469)

Per-write read provenance — forwarded to the internal executor as
`{ writeProvenance }`. Default **`'off'`** (footprintjs's own default):
every recording is byte-identical to earlier releases.

With `'reads-prefix'`, each recorded write also stores the keys that were
tracked-read BEFORE it, which upgrades what the trace layer can claim about
a value: a downstream write is linked to this value because that write's
own read-prefix names the key — and a write whose prefix omits it is
excluded exactly. That is the difference between "this stage read A and
wrote B, in some order the log cannot see" and a recorded dependency.

Turn it on when you intend to DEBUG the run: `traceVariable` reports
`coverage: 'exact'` only under this dial, and only then will `walkToRoot`
take a deterministic `narrowedBy: 'dataflow'` hop instead of an embedding
guess. Cost is one small array copy per write.

***

### writeTracking?

> `readonly` `optional` **writeTracking?**: `RetentionPolicy`

Defined in: [src/core/agent/types/observation.ts:64](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/observation.ts#L64)

Write-tracking policy for the snapshot's per-stage write view
(footprintjs `StageSnapshot.stageWrites`), the sibling of
`readTracking`. Forwarded to the internal executor as `{ writeTracking }`.

- `'summary'` (Agent default) — each written key records a cheap
  `WriteSummaryMarker` (`{ __writeSummary, type, size, preview? }`)
  instead of the full written value. The execution tree nests one stage
  inside the next, and a ReAct pass rewrites growing arrays (`history`,
  decision lists), so full values grew the recorded tree with the SQUARE
  of the run length: measured at 19 model calls, 3.6 of a 3.85 MB tree.
- `'full'` — footprintjs's own default: every written value is kept in
  `stageWrites`. Set it explicitly if you read written VALUES off
  `agent.getSnapshot()` (not just keys), or for a native stored-cause
  capture, which needs every capture dial at `'full'`.
- `'off'` — writes are not recorded; `stageWrites` is absent.

The commit log, the narrative and `onWrite` events are IDENTICAL in every
mode. `onCommit` is not: its `mutations` are this same write view, so each
`mutations[].value` is a `WriteSummaryMarker` under `'summary'` (keys and
operations unchanged) and `mutations` is empty under `'off'`. A recorder
that needs committed values reads them from `onWrite` or from the commit
log (`commitValueAt`), which every mode keeps. A redaction policy applies
first: a marker describes what the policy retains, never the raw value.
Note the Agent default (`'summary'`) is deliberately cheaper than
footprintjs's (`'full'`), as `readTracking`'s is.

Forwarded to the agent's OWN executor (its runs and resumes). An agent
mounted inside a composition (`Sequence`, `Parallel`, `Loop`, …) runs
under that composition's executor, which keeps the engine's defaults
(`'full'`), as `readTracking` and `commitValues` do.

#### Inherited from

`AgentObservationOptions.writeTracking`
