---
title: Flow event payloads
description: Related recorder payloads, with a section for each interface.
---


## Interface: StageEvent

Defined in: node\_modules/footprintjs/dist/types/lib/scope/types.d.ts:68

### Extends

- `RecorderContext`

### Properties

#### correlation?

> `readonly` `optional` **correlation?**: `RunCorrelation`

Defined in: node\_modules/footprintjs/dist/types/lib/scope/types.d.ts:22

The run's correlation (10.1) — the same frozen object as `TraversalContext.correlation` on the flow events
and `getSnapshot().correlation`. Absent — no key — when the run's env gave none.

##### Inherited from

`RecorderContext.correlation`

***

#### duration?

> `optional` **duration?**: `number`

Defined in: node\_modules/footprintjs/dist/types/lib/scope/types.d.ts:69

***

#### pipelineId

> **pipelineId**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/scope/types.d.ts:16

##### Inherited from

`RecorderContext.pipelineId`

***

#### runtimeStageId

> **runtimeStageId**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/scope/types.d.ts:15

Unique per-execution-step identifier. Format: [subflowPath/]stageId#executionIndex

##### Inherited from

`RecorderContext.runtimeStageId`

***

#### stageId

> **stageId**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/scope/types.d.ts:13

Stable stage identifier (matches spec node id).

##### Inherited from

`RecorderContext.stageId`

***

#### stageName

> **stageName**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/scope/types.d.ts:11

##### Inherited from

`RecorderContext.stageName`

***

#### timestamp

> **timestamp**: `number`

Defined in: node\_modules/footprintjs/dist/types/lib/scope/types.d.ts:17

##### Inherited from

`RecorderContext.timestamp`


---


## Interface: FlowBreakEvent

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:298

Event passed to FlowRecorder.onBreak.

### Properties

#### propagatedFromSubflow?

> `optional` **propagatedFromSubflow?**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:316

When true, this break event was raised on the PARENT because an inner
subflow's break propagated up (via `SubflowMountOptions.propagateBreak`).
The originating inner break fires its own `onBreak` event separately
— this flag lets recorders distinguish the two.

***

#### reason?

> `optional` **reason?**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:309

Optional free-form reason supplied by `scope.$break(reason)`. Absent
when the stage invoked `$break()` without an argument. Propagates when
a subflow is mounted with `propagateBreak: true` — the outer break
event carries the inner break's reason too. Under a redaction policy it
is the placeholder when the stage read a selected value, its args hold a
selected key, or `logs.breakReason` is selected by name.

***

#### stageName

> **stageName**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:299

***

#### traversalContext?

> `optional` **traversalContext?**: [`TraversalContext`](/docs/api/interfaces/TraversalContext)

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:300


---


## Interface: FlowDecisionEvent

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/decisionEvent.d.ts:6

Event passed to FlowRecorder.onDecision. `fellBack` and `returned` are present only when the chart's default ran.

### Extends

- `Partial`\<`DecisionFallback`\>

### Properties

#### chosen

> **chosen**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/decisionEvent.d.ts:9

Display name of the branch that ran.

***

#### decider

> **decider**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/decisionEvent.d.ts:7

***

#### description?

> `optional` **description?**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/decisionEvent.d.ts:11

***

#### evidence?

> `optional` **evidence?**: `DecisionEvidence`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/decisionEvent.d.ts:14

Structured decision evidence from decide() helper.

***

#### fellBack?

> `optional` **fellBack?**: `true`

Defined in: node\_modules/footprintjs/dist/types/lib/recorder/decisionFallback.d.ts:2

##### Inherited from

`Partial.fellBack`

***

#### rationale?

> `optional` **rationale?**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/decisionEvent.d.ts:10

***

#### returned?

> `optional` **returned?**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/recorder/decisionFallback.d.ts:7

The id the decider returned, as text, cut to 80 characters. It is `'[REDACTED]'` when the stage read a value
the redaction policy selects, as a break reason is (`docs/guides/scope.md`).

##### Inherited from

`Partial.returned`

***

#### traversalContext?

> `optional` **traversalContext?**: [`TraversalContext`](/docs/api/interfaces/TraversalContext)

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/decisionEvent.d.ts:12


---


## Interface: FlowErrorEvent

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:319

Event passed to FlowRecorder.onError.

### Properties

#### caughtInto?

> `optional` **caughtInto?**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:328

The state key the step keeps this error under (`catchError`). Present: the run goes on. Absent: this failure goes
up, and ends the run unless a mount above keeps it or a best-effort fan-out goes on without the branch.

***

#### channel?

> `optional` **channel?**: `"flow"`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:336

Explicit channel discriminant — `'flow'` on every engine-dispatched
event. `isFlowEvent()` checks it first (backlog B3); optional so
consumer-fabricated events (tests, replays) remain type-valid and fall
back to the legacy pipelineId-absence heuristic.

***

#### message

> **message**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:321

***

#### stageName

> **stageName**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:320

***

#### structuredError

> **structuredError**: `StructuredErrorInfo`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:323

Structured error details — preserves field-level issues, error codes, etc.

***

#### traversalContext?

> `optional` **traversalContext?**: [`TraversalContext`](/docs/api/interfaces/TraversalContext)

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:329


---


## Interface: FlowForkEvent

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:251

Event passed to FlowRecorder.onFork.

### Properties

#### children

> **children**: `string`[]

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:253

***

#### parent

> **parent**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:252

***

#### traversalContext?

> `optional` **traversalContext?**: [`TraversalContext`](/docs/api/interfaces/TraversalContext)

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:254


---


## Interface: FlowLoopEvent

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:291

Event passed to FlowRecorder.onLoop.

### Properties

#### description?

> `optional` **description?**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:294

***

#### iteration

> **iteration**: `number`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:293

***

#### target

> **target**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:292

***

#### traversalContext?

> `optional` **traversalContext?**: [`TraversalContext`](/docs/api/interfaces/TraversalContext)

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:295


---


## Interface: FlowNextEvent

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:243

Event passed to FlowRecorder.onNext.

### Properties

#### description?

> `optional` **description?**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:246

***

#### from

> **from**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:244

***

#### to

> **to**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:245

***

#### traversalContext?

> `optional` **traversalContext?**: [`TraversalContext`](/docs/api/interfaces/TraversalContext)

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:247


---


## Interface: FlowSelectedEvent

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:257

Event passed to FlowRecorder.onSelected.

### Properties

#### evidence?

> `optional` **evidence?**: `SelectionEvidence`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:263

Structured selection evidence from select() helper.

***

#### parent

> **parent**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:258

***

#### selected

> **selected**: `string`[]

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:259

***

#### total

> **total**: `number`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:260

***

#### traversalContext?

> `optional` **traversalContext?**: [`TraversalContext`](/docs/api/interfaces/TraversalContext)

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:261


---


## Interface: FlowStageEvent

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:230

Event passed to FlowRecorder.onStageExecuted.

### Properties

#### description?

> `optional` **description?**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:232

***

#### stageName

> **stageName**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:231

***

#### stageType

> **stageType**: `StageType`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:240

Which kind of stage completed. The engine fires `onStageExecuted`
uniformly for every stage kind (proposal #003); consumers route by
`stageType` without a chart-spec lookup.

***

#### traversalContext?

> `optional` **traversalContext?**: [`TraversalContext`](/docs/api/interfaces/TraversalContext)

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:234

Traversal context from the engine — read-only, set by traverser.


---


## Interface: FlowSubflowEvent

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:266

Event passed to FlowRecorder.onSubflow.

### Properties

#### description?

> `optional` **description?**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:271

Build-time description of what this subflow does.

***

#### mappedInput?

> `optional` **mappedInput?**: `Record`\<`string`, `unknown`\>

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:274

Mapped input values sent INTO the subflow (from inputMapper/inputKeys). Present on entry events.

***

#### name

> **name**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:267

***

#### outputState?

> `optional` **outputState?**: `Record`\<`string`, `unknown`\>

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:276

Subflow shared state at exit. Present on exit events.

***

#### subflowId?

> `optional` **subflowId?**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:269

Subflow identifier — use this to look up the full spec via the manifest.

***

#### traversalContext?

> `optional` **traversalContext?**: [`TraversalContext`](/docs/api/interfaces/TraversalContext)

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:272


---


## Interface: FlowSubflowRegisteredEvent

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:279

Event passed to FlowRecorder.onSubflowRegistered (dynamic subflow attachment).

### Properties

#### description?

> `optional` **description?**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:285

Build-time description.

***

#### name

> **name**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:283

Human-readable name.

***

#### specStructure?

> `optional` **specStructure?**: `unknown`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:287

Full spec structure (when available from buildTimeStructure).

***

#### subflowId

> **subflowId**: `string`

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:281

Subflow identifier.

***

#### traversalContext?

> `optional` **traversalContext?**: [`TraversalContext`](/docs/api/interfaces/TraversalContext)

Defined in: node\_modules/footprintjs/dist/types/lib/engine/narrative/types.d.ts:288
