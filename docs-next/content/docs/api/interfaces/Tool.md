---
title: Tool<TArgs, TResult>
---

# Interface: Tool\<TArgs, TResult\>

Defined in: [src/tools/tools.ts:52](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/tools.ts#L52)

One executable tool the Agent can call.

- `schema` is what the LLM sees (name, description, JSON schema).
- `execute` runs when the LLM requests this tool with the given args.
  Returns anything JSON-serializable; the framework forwards it back
  to the LLM as the tool result.

## Type Parameters

### TArgs

`TArgs` = `Record`\<`string`, `unknown`\>

### TResult

`TResult` = `unknown`

## Properties

### argumentsFrom?

> `readonly` `optional` **argumentsFrom?**: readonly `string`[]

Defined in: [src/tools/tools.ts:296](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/tools.ts#L296)

WHERE THIS TOOL'S ARGUMENTS COME FROM (9.60.0) — the names of tools
whose RESULTS ground what a caller passes here (`screen_fire` fires at
ids that `whats_here` listed). Declared by the author, never inferred:
only the author knows the dependency. The dangling-reference check
reads it at composition — when a declared ground's results have left
the window (`WindowRecord.droppedObservations`) and were not
re-established, offering this tool files a finding. Omitted → this
tool is never that check's subject, byte-identical.

***

### askOrAssume?

> `readonly` `optional` **askOrAssume?**: `Readonly`\<`Record`\<`string`, `ArgumentRule`\>\>

Defined in: [src/tools/tools.ts:407](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/tools.ts#L407)

PER-ARGUMENT RULES (the inputs layer, honesty layer 2) — what the library
does when a call leaves an argument out. `{ assume: value }`: the library
FILLS the value (the tool never does) and files it on the findings ledger
as `default`, so the answer's standing says the value was assumed.
`{ ask: question, choices? }`: the PERSON gives the value — the library
asks ONCE for everything a batch of calls left out, before anything in the
batch runs, through the typed input pause (`isInputPause`,
`agent.resume(checkpoint, { requestId, values })`), and files the answer
as `answered`. A present value runs as sent, filed as the model's own.

The served copy of the schema drops a ruled argument from `required` and
says the rule in the property's description; the registry schema — which
`validateToolArgs` judges and `mcpServe` serves — is never edited.
Carried over MCP in `_meta.agentfootprint`. Declaring it arms the inputs
layer's mount (`sf-inputs`) on an agent that registers the tool; a ruled
tool that only a ToolProvider serves needs `AgentBuilder.inputsLayer()`,
and without it the call is refused rather than run unruled.
Omitted → byte-identical.

#### Example

```ts
askOrAssume: { window: { assume: '2h' } }
askOrAssume: { window: { ask: 'Which period should the search cover?', choices: ['1h', '24h'] } }
```

***

### capabilities?

> `readonly` `optional` **capabilities?**: readonly [`ToolCapability`](/docs/api/type-aliases/ToolCapability)[]

Defined in: [src/tools/tools.ts:167](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/tools.ts#L167)

What this tool touches, DECLARED by whoever wrote it (9.11.0).

The framework never infers this. A tool's capabilities are not knowable
from its name, its schema or its description, and classifying them by guess
would rest a policy decision on a heuristic — so a tool that says nothing
gets nothing asked about it, exactly as before.

**Enforced when both sides speak.** When a tool declares a capability AND
the configured `PermissionChecker` declares it `governs` that capability,
the dispatch loop asks once per declared capability, right after the
`'tool_call'` check allows — `check({ capability: 'external_net', target:
'<tool name>' })`. Either side silent → not asked, not refused. A denial
lands like every other refusal in the loop: the tool does not run and the
model reads a result it can adapt to.

#### Example

```ts
a tool the operator wants governed as a network egress
  defineTool({
    name: 'fetch_invoice',
    description: 'Fetch an invoice PDF from the billing service',
    capabilities: ['external_net', 'user_data'],
    inputSchema: { … },
    execute: async ({ id }) => …,
  });
```

***

### checkIn?

> `readonly` `optional` **checkIn?**: [`CheckInDemand`](/docs/api/type-aliases/CheckInDemand)

Defined in: [src/tools/tools.ts:111](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/tools.ts#L111)

Declarative demand for a human check-in BEFORE this tool runs — consent
for a consequential action, with an evidence pack riding the ask.
`'always'` trips on every call; a `(args, ctx) => boolean` predicate trips
selectively (e.g. only refunds over $1000). When it trips the tool-dispatch
loop pauses BEFORE execute and surfaces a `CheckInRequest`; the human
answers with `checkInApproved` / `checkInDeclined`. Omitted → byte-identical
behavior (no gate, no events, no pause). See `.checkIn()` on the Agent
builder to configure the evidence pack. Ordered AFTER the permission gate
and arg-validation, BEFORE credential resolution.

Non-generic here (a `Tool` widens into `Tool[]` registries); `defineTool`
exposes a predicate typed to the tool's args at the CALL site.

***

### checkInComponent?

> `readonly` `optional` **checkInComponent?**: [`AskComponent`](/docs/api/interfaces/AskComponent)

Defined in: [src/tools/tools.ts:123](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/tools.ts#L123)

Which REGISTERED screen component collects this tool's check-in decision
(9.24.0) — ids and props only, never markup. Rides the `CheckInRequest`
when the gate trips, so the answering screen renders its own registered
component instead of prose. Meaningless without `checkIn` and refused
beside its absence at `defineTool` — a component for a gate that never
fires is configuration that lies. A `propsRef` here must resolve in the
RUN's artifact scope when the gate trips (validated at raise time); a
check-in fires BEFORE `execute`, so the tool cannot mint it mid-call —
static declarations usually want inline `props`.

***

### composedOf?

> `readonly` `optional` **composedOf?**: readonly `string`[]

Defined in: [src/tools/tools.ts:317](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/tools.ts#L317)

THE NAMED INGREDIENT TOOLS THIS TOOL IS COMPOSED OF (9.76.0) — the
registered tools its body calls through the run's own dispatch
(`ctx.tools`), declared by the author, never inferred.

Consumer-side readers, which is what earns it a place here (the
`resultKind` / `argumentsFrom` law — a declaration rails read, nothing
that governs execution): the agent-build drift gate asserts every named
ingredient is a registered tool, so a runbook whose inventory tool was
renamed fails the BUILD by name instead of failing its first run; and it
joins the MCP `_meta` declaration list so a composed tool served over the
wire says what it is made of.

Checked at AGENT BUILD, not at definition — the ingredients need not
exist before this tool is defined, and the catalog is only complete once
every `.tool()` registration has landed. Tools delivered by a
`ToolProvider` are invisible to the check (there is no build-time list);
with a provider configured the gate warns instead of refusing.
Omitted → nothing is checked, byte-identical.

***

### displayName?

> `readonly` `optional` **displayName?**: `string`

Defined in: [src/tools/tools.ts:498](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/tools.ts#L498)

THE APP'S OWN WORDS for what a call of this tool does — "loading the
attached data" — read by a PERSON. The registered name (`schema.name`) is
the model's vocabulary, and an app may forbid showing it, so the standing
line (`.answerLayer({ standingLine: true })`) names a reason's calls ONLY
by this — "Not sure — loading the attached data reported no matching
results" — and uses it in its assumed clause; the limits block marks the
items this call declared with it and names its `Period:` / "In progress"
lines by it. A call whose tool declares none is counted ("and 1 other
call"), never named there. Not every surface uses it yet: the time
layer's limits lines and the answer account's rows still print the
registered name (a known follow-up).

One plain line of at most 60 characters (`lib/displayName.ts` — no control,
line separator or invisible format character), stored trimmed; refused at
`defineTool` and again at registration. Write it to read as the subject of
a sentence ("loading the attached data", "the order lookup"). It names the
call and changes nothing else: not the standing, not what the model sees.
Omitted → byte-identical.

***

### effects?

> `readonly` `optional` **effects?**: `"read"`

Defined in: [src/tools/tools.ts:452](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/tools.ts#L452)

`'read'` — this tool changes nothing (design R6). A declaration a later
check reads, never one that governs execution: only an `effects: 'read'`
written in `defineTool`, on a LOCAL tool, counts
(`readOnlyByDeclaration`); a hand-set field, an MCP annotation or a remote
`readOnlyHint` never does, and a remote tool carrying it is refused at
registration (`effects-on-remote`). It never crosses MCP. Omitted →
byte-identical.

***

### gates?

> `readonly` `optional` **gates?**: `boolean`

Defined in: [src/tools/tools.ts:331](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/tools.ts#L331)

WHETHER THIS TOOL'S PROCEDURE CAN RAISE AN APPROVAL GATE (9.76.0) — a
mid-run pause that asks a human before continuing. Declared, never
inferred (the `capabilities` law): the framework cannot see through a
tool boundary into an inner chart that gates.

Consumer-side readers: composition-time checks that must refuse a gating
tool where a pause cannot be resumed (a fan-out branch — the runbook
grammar's compiler is the named reader). It does not govern execution;
the runtime pause refusal remains the backstop for a tool that omits it.
`false` is a declaration too ("this procedure never gates"), distinct
from saying nothing. Omitted → byte-identical.

***

### needs?

> `readonly` `optional` **needs?**: `CredentialNeed`

Defined in: [src/tools/tools.ts:69](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/tools.ts#L69)

Declare-and-push: a credential this tool needs. The framework resolves it
 BEFORE invoking and injects `ctx.credential`; it is NOT in `schema`, so the
 LLM never sees or fills it.

***

### owner?

> `readonly` `optional` **owner?**: `ToolOwner`

Defined in: [src/tools/tools.ts:285](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/tools.ts#L285)

WHO OWNS THIS TOOL (9.60.0) — the identity edge, stamped at the one
moment the code demonstrably knows both ends: registration. Before
this field, ownership was only DERIVABLE (from the per-pass
InjectionRecord, or the maps kernel's MountedMap) — a checker asking
"who owns get_zones" between registration and the first tools-slot
pass had no answer, and a static `.tool()` registration's sourceId
was just the tool's own name. The Context Integrity checks read this
stamp and never infer identity; a tool without one is `unreachable`
to subject-joined checks, which the disposition ledger counts.
Omitted → exactly today's bytes (`source: 'registry'`).

***

### period?

> `readonly` `optional` **period?**: [`ToolPeriod`](/docs/api/interfaces/ToolPeriod)

Defined in: [src/tools/tools.ts:424](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/tools.ts#L424)

WHICH ARGUMENTS SET THE PERIOD the answer covers, how their values are
spelled, and the facts about the source. Today's single argument
(`argument` + `spelling`: `lookback` `24h`, `signed-lookback` `-24h`,
`iso-range`, `wall-range` with a `zoneArgument`; or `accepts` for
several) is sugar over `forms` — every shape the tool takes: `bounds`
(two arguments, each an `iso` instant, `epoch-ms`, `epoch-s`, a `date` or
a `wall` time), `joined`, `object`, `day`, `lookback` with its `units`.
Facts: `direction`, `retention`, `maxRange`, `granularity`,
`filtersToAsked`. Each argument must carry an `askOrAssume` rule (an
`object` form's argument excepted — a ruled argument is flat). Rows for
them carry `period: true`. Under `.time()` the library fills a period
the model left out from the turn's one window, binds a sent one to the
person's window, and hands the tool `ctx.time`. Carried over MCP in
`_meta.agentfootprint.period`. Omitted → byte-identical.

***

### repeatedWhen?

> `readonly` `optional` **repeatedWhen?**: `"arguments"`

Defined in: [src/tools/tools.ts:380](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/tools.ts#L380)

FINGERPRINT THE REPEATED-CALL LEDGER ON ARGUMENTS ALONE (9.62.0) —
`'arguments'` tells `core/agent/repeatedCall.ts` that this tool's own
RESULT is not evidence of repetition and must not be folded into the
match key.

The repeated-call nudge exists to catch a model calling the same tool
with the same arguments and getting nowhere. By default it proves "got
nowhere" by also requiring the RESULT to match — a `check status` call
returning a different status is progress, not a loop, and the default
rule (correctly) says nothing about it. That default quietly breaks for
a tool whose result is not a function of its arguments on purpose: a
screen/UI tool that stamps a fresh version number, timestamp, or cursor
into every answer so a human or a downstream cache can tell which
render is current. Call a tool like that twice with byte-identical
arguments and the default fingerprint never matches — the detector is
silently inert for it, forever. This was found in a real recorded
failure: an agent re-fired a completed navigation sequence and nothing
noticed, because each fire's fresh stamp made it look like new
information.

Declared, never inferred — the `capabilities` / `resultClass` law. Only
the tool's author knows whether its result is signal or a stamp;
guessing from a name or a response shape would rest a detector on a
heuristic the framework cannot verify. The note's wording changes to
match when this fires (it stops claiming the result matched, because it
did not) — see `repeatedCall.ts` for both sentences.

**This never suppresses execution.** The ledger only ever appends a
teaching sentence to a result the tool already returned, strictly AFTER
`execute` ran — the same anti-guarantee `runCheckpoint.ts` and
`Agent.ts` document for tool calls generally (durability replay,
resumed runs, and every retry of this kind still execute the tool; there
is no dedup here or anywhere else in this library).

Omitted → byte-identical behavior: the ledger keeps folding the result
into the key exactly as it always has, for every tool that does not
declare this.

#### Example

```ts
a screen tool whose result always carries a fresh version stamp
  defineTool({
    name: 'render_screen',
    description: 'Render the named screen',
    repeatedWhen: 'arguments',
    inputSchema: { … },
    execute: async ({ view }) => `rendered ${view} @v${Date.now()}`,
  });
```

***

### resultCeiling?

> `readonly` `optional` **resultCeiling?**: [`ToolResultCeiling`](/docs/api/interfaces/ToolResultCeiling)

Defined in: [src/tools/tools.ts:176](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/tools.ts#L176)

The refusing ceiling on THIS tool's result (9.20.0): when the handler's
stringified return exceeds `maxChars`, the model reads a teaching refusal
naming the true size, the ceiling and how to narrow — and the oversized
payload never enters context, history or any event. See
[ToolResultCeiling](/docs/api/interfaces/ToolResultCeiling) for why refusal, not truncation. Omitted →
byte-identical behavior (nothing measured, nothing emitted).

***

### resultClass?

> `readonly` `optional` **resultClass?**: [`ToolResultClass`](/docs/api/type-aliases/ToolResultClass)

Defined in: [src/tools/tools.ts:187](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/tools.ts#L187)

The declared CLASS of this tool's results (9.53.0) — what kind of answer
it gives (`'triage'` — a health/fault verdict; `'inventory'` — a
population listing). Declared, never inferred (the `capabilities` law),
and validated at definition against the closed set. The
`check:semantics` gate keys its per-class rules on it — a `'triage'`
tool whose sample result declares no coverage fails the build by name.
Omitted → no class rules; the semantic-envelope rules still apply to any
result that carries the `af_semantics` marker.

***

### resultColumns?

> `readonly` `optional` **resultColumns?**: `Readonly`\<`Record`\<`string`, [`ColumnType`](/docs/api/type-aliases/ColumnType) \| [`ColumnDeclaration`](/docs/api/interfaces/ColumnDeclaration)\>\>

Defined in: [src/tools/tools.ts:270](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/tools.ts#L270)

WHAT THIS TOOL'S ROWS CONTAIN (9.78.0) — column name to type, the
sibling of [Tool.resultKind](/docs/api/interfaces/Tool#resultkind). `resultKind` says what the result IS;
this says what it CONTAINS.

THE MEASURED FAILURES, all three the same shape — a number became
something else, and nothing noticed at the seam:

  1. `str(m.get("logical_unit_number") or "")` — LUN 0 is falsy, so LUN 0
     was stored as an EMPTY STRING on 2,094 mappings, and a host group
     missing the LUN an initiator probes first became indistinguishable
     from one that had it.
  2. `round(mib / 1024, 1)` rendered an 8 MiB disk as `0.0 GB`, which
     reads as NO DISK during a live incident.
  3. A family of tools returned their numbers as quoted strings
     (`"1240"`), which silently blanked every chart, because nothing
     downstream could tell a measure from a label.

Declaring the columns gives the library something to check the rows
against. It catches 1 and 3. It cannot catch 2, and says so: the check
judges TYPE, never MEANING (see `COLUMN_TYPE_CEILING`, quoted verbatim
into every finding).

A promise about what it NAMES, never a closed schema — an unlisted column
is allowed and never judged. Two spellings: a bare type, or the object
form when a column may legitimately hold nothing.

ARMED BY TWO HALVES, like every write-seam check: this declaration AND
the operator's `checkColumnTypes` dial (default `'off'`). Omitted, or
with the dial off → exactly today's bytes; nothing is measured, no
finding is filed, and the model reads the rows the tool returned.

#### Example

```ts
the LUN report that lost its zeroes
  defineTool({
    name: 'host_group_mappings',
    description: 'The LUN mappings of a host group',
    resultKind: 'dataset/rows',
    resultColumns: {
      logical_unit_number: 'number',
      host_group: 'string',
      comment: { type: 'string', nullable: true },
    },
    inputSchema: { … },
    execute: async () => [{ logical_unit_number: 0, host_group: 'vdi-a' }],
  });
```

***

### resultKind?

> `readonly` `optional` **resultKind?**: `string`

Defined in: [src/tools/tools.ts:223](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/tools.ts#L223)

THE ARTIFACT KIND A PLACED RESULT IS MINTED UNDER (9.70.0) — this tool's
result in the CONSUMER's vocabulary (`'dataset/rows'`), not the
framework's.

Artifact PLACEMENT (`artifacts: { store, placement }`) checks an oversized
result into the store and hands the model a claim ticket. Absent this
field it mints under `tool-result/<toolName>` — honest, and unspendable:
`wants` is exact-match on kind BY LAW (no wildcards, no hierarchy), so a
downstream `wants: { dataset: 'dataset/rows' }` refuses the very ticket
the framework just minted, as a kind mismatch. Field-verified: the
consumer had to re-mint by hand at the seam, which is the framework
declining to carry its own ref.

The fix is DECLARED, never inferred (the `capabilities` / `resultClass`
law) and never a loosening of the matcher: only the author knows what
their tool actually produces, and `wants` staying exact is what makes a
ticket a promise. Declaring `resultKind` makes the MINT speak the
consumer's vocabulary instead.

A non-empty string; an empty or blank one is refused at `defineTool`,
because a kind is what a ticket is redeemed against and a blank kind
redeems against nothing. Omitted → exactly today's bytes
(`tool-result/<toolName>`, and no measurement at all without placement).

#### Example

```ts
a tool whose placed result a `wants` consumer can spend
  defineTool({
    name: 'get_rows',
    description: 'Fetch the rows of a dataset',
    resultKind: 'dataset/rows',
    inputSchema: { … },
    execute: async () => …,
  });
  // elsewhere: defineTool({ name: 'chart', wants: { dataset: 'dataset/rows' }, … })
```

***

### resultRowsets?

> `readonly` `optional` **resultRowsets?**: readonly [`ToolResultRowset`](/docs/api/interfaces/ToolResultRowset)[]

Defined in: [src/tools/tools.ts:272](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/tools.ts#L272)

Explicit named final-result bindings; also requires checkColumnTypes.

***

### retryIdentity?

> `readonly` `optional` **retryIdentity?**: (`entry`) => \{ `proposal`: `string`; `retries?`: `CallOccurrenceKey`; \} \| `undefined`

Defined in: [src/tools/tools.ts:61](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/tools.ts#L61)

Optional synchronous host attestation, called at native entry on an assessed turn.
Give every attempt of one request the same non-sensitive opaque proposal (1–128 characters).
Only an explicit retries address can retire that exact earlier failed call. The host
must verify the request independently of model text, provider IDs and equal arguments.
Keep addresses scoped to the current request. The record stores the proposal digest.
This declares evidence only and never requests another execution.

#### Parameters

##### entry

###### callOccurrenceKey

`CallOccurrenceKey`

###### runId?

`string`

###### toolCallId

`string`

#### Returns

\{ `proposal`: `string`; `retries?`: `CallOccurrenceKey`; \} \| `undefined`

***

### schema

> `readonly` **schema**: [`LLMToolSchema`](/docs/api/interfaces/LLMToolSchema)

Defined in: [src/tools/tools.ts:53](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/tools.ts#L53)

***

### script?

> `readonly` `optional` **script?**: [`ToolScript`](/docs/api/interfaces/ToolScript)

Defined in: [src/tools/tools.ts:477](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/tools.ts#L477)

THIS TOOL RUNS A PROGRAM, and `argument` is the ONE string argument that
carries it (`language` is the program's language, the info string of the
fence it is shown in). Declared, never inferred: the library never reads
it off a tool's name, a property named `code` or the description, and a
tool that runs code without declaring it has no submissions on the record.

While `.namesAndNumbersFromEvidence({ code: 'match' })` or
`.scriptTravelsWithTheAnswer()` is on, every call of the tool files one
`script` row on the findings ledger: the program SUBMITTED to the tool
(after any before-tool middleware) and what the runner reported. A fenced
block the model shows is then matched, byte for byte, against this turn's
submissions; the program itself is never evidence for a value.
`codeRunnerTool` declares `{ argument: 'code', language }`. Refused at
`defineTool` (and at the dispatch and MCP doors, `tools/script.ts`) when
`argument` is not a declared string property of the input schema.
Carried over MCP in `_meta.agentfootprint.script`. Omitted →
byte-identical.

#### Example

```ts
script: { argument: 'query', language: 'sql' }
```

***

### search?

> `readonly` `optional` **search?**: [`ToolSearch`](/docs/api/interfaces/ToolSearch)

Defined in: [src/tools/tools.ts:442](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/tools.ts#L442)

WHAT ONE CALL OF THIS TOOL SEARCHES — declared once, as typed data, so the
library composes each call's coverage from the arguments the call actually
ran with (`semantics/coverage/search/`). Every `inputSchema` property is
classified by role (`population`, `filter`, `period`, `source`, `cap`,
`page`, `inert`), with a default where `execute` applies one
(`whenOmitted`: a value, or `{ any: true }`); `fixed` names the qualifiers
the tool always applies; `gaps` the ground it never reaches, each with the
facet it `bears` on; `complete: 'within-arguments'` lets a call stand for
the whole population, filters and period in effect. The result says
`absent({ what, checked: 'declared' })` (or `coverage(rows, { checked:
'declared' })`) and the funnel composes the rest: composition can only
under-claim, relative to a true declaration. Refused at `defineTool`, and
again at the agent's registration, when malformed. Carried over MCP in
`_meta.agentfootprint.search`, where it composes rows marked
`composed: 'remote'` that establish nothing. Omitted → byte-identical.

***

### source?

> `readonly` `optional` **source?**: `string`

Defined in: [src/tools/tools.ts:141](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/tools.ts#L141)

Where this tool came from — the name of the MCP server that served it.

**Absent means "this agent's own".** A tool you wrote with `defineTool`
carries nothing here, and that absence is the fact: nobody else supplied
it. A tool that arrived over MCP carries the client's `name`
(`mcpClient({ name: 'aws-mcp' })`), because the same tool NAME can come
from two servers and a policy that cannot tell them apart governs both.

It travels to the decision point as `ToolMiddlewareContext.toolSource` —
the tool-dispatch chain and `mcpServe`'s serving-side chain read the same
field.

Set by `mcpClient` / `mockMcpClient`. `defineTool` never sets it, so it
cannot be spoofed by accident; a hand-built `Tool` may set it deliberately
when it is genuinely relaying another source's tool.

***

### wants?

> `readonly` `optional` **wants?**: `Readonly`\<`Record`\<`string`, `string`\>\>

Defined in: [src/tools/tools.ts:96](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/tools.ts#L96)

Declared artifact ARGUMENTS (9.22.0) — argument name → the artifact
`kind` it must resolve to (e.g. `wants: { dataset: 'dataset/rows' }`).

The `needs` precedent applied to data: the MODEL passes the ~26-char
`art_…` ref as the argument (declare it `type: 'string'` in
`inputSchema`), and at dispatch — BEFORE `execute` — the framework
redeems it under the run's own scope and kind-checks the meta. The
handler receives the RESOLVED DATA in `args` (and the claim tickets on
`ctx.wanted`); a stale, unknown, or wrong-kind ref never reaches the
tool — the model reads a teaching refusal listing the live refs of the
wanted kind. Resolution rides `agentfootprint.artifacts.resolved`;
refusals ride `artifacts.refused` with `op: 'dispatch'`.

**Whether the model MAY omit it is your `inputSchema`'s to say.** Name
the argument in `required` and dispatch refuses the call by name when no
ref arrives — the handler is never entered believing the framework
resolved something it did not. Leave it out and an omitted argument is
the model choosing not to use one: the tool runs, `args` carries no such
key, and `ctx.wanted` has no entry for it.

Requires an attached store: an Agent refuses at BUILD when a statically
registered tool declares `wants` with no `artifacts` configured (config
that lies otherwise); other dispatch doors refuse at dispatch, by name.
Omitted → byte-identical behavior (nothing resolved, nothing measured).

## Methods

### execute()

> **execute**(`args`, `ctx`): `TResult` \| `Promise`\<`TResult`\>

Defined in: [src/tools/tools.ts:499](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/tools.ts#L499)

#### Parameters

##### args

`TArgs`

##### ctx

[`ToolExecutionContext`](/docs/api/interfaces/ToolExecutionContext)

#### Returns

`TResult` \| `Promise`\<`TResult`\>
