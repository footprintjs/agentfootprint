**Mixed** — six compositions over the four declared control-flow shapes
(sequence, parallel, branch, iteration): the four shapes, each a thin typed
wrapper over one footprintjs builder primitive, plus `workflow()` (a sequence
with typed hand-offs) and `graph()` (a fixed DAG run level by level) — and one
merge step that runs inside the walk and composes a turn of its own.
Map: `Sequence.ts`, `Conditional.ts`, `Loop.ts`, and Parallel's declared half
(`Parallel.ts` · `Parallel`, the builder that names branches and a merge
strategy): what could happen, still, never changed by a walk.
Walker + Lens: `Parallel/merge.ts` · `mergeWithLLM`. It runs during the fan-in, and
the merging model's whole user turn is the library's own assembly, not the
caller's: the caller supplies `opts.prompt`, and this function appends a
library-authored `<id>…</id>` fencing of every branch's output, escaped by
`Parallel/merge.ts` · `xmlEscape` so a branch cannot close its own tag and speak
outside it. It then puts that turn on the wire with `opts.provider.complete` and
brackets the call with `agentfootprint.stream.llm_start` / `llm_end`. This is
the same ground on which `src/patterns/` is Mixed for `LlmRouter.ts` ·
`compileRouterPrompt` — core-flow is the layer that one is built on, so "never
changed by a walk" holds for the other three shapes, not for this function.

# `src/core-flow/` — compositions

## What lives here

Six compositions, all on the main barrel (`src/index.ts`). Four are the control-flow shapes, each a thin wrapper over a footprintjs builder primitive, adding typed events, symmetric fluent API, and integration with the 4 core recorders. `workflow()` and `graph()` are built from the same shapes (Decisions 10–13 cover them too).

```
core-flow/
├── Sequence.ts      Sequential chain of runners (step → step → step).
├── Parallel.ts      Fan-out: N branches run concurrently, then merge.
├── Conditional.ts   Predicate-gated routing (one of N branches runs).
├── Loop.ts          Iteration under an iteration budget (default 10, at most 500).
├── Workflow.ts      workflow(): sequential steps whose hand-offs the compiler checks;
│                    a structured value reaches the next step unchanged.
├── Graph.ts         graph(): a fixed DAG of runners, levelized at build time; the
│                    nodes of one level run together.
└── childOutcome.ts  How a composition reads a child's own outcome (Decision 11).
```

### Direct group assessment

A directly run Sequence, Parallel, Conditional or Loop can opt in to a group standing and coverage on its final event. The inline recorder joins a sanctioned Agent terminal to its final branch and owning member settlement. Finalize verifies those positions against one served snapshot when a terminal is available. The summary has zero witness examples. A serialized restore keeps its scope gap even when later member assessments are available.

## Architectural decisions

### Decision 1: Four control-flow shapes; six compositions

The four control-flow primitives from programming-language theory are **sequence**, **parallel**, **branch**, **iteration**, and `Sequence`, `Parallel`, `Conditional` and `Loop` are one each. Every higher-level pattern (Swarm, MapReduce, ToT, Reflection, Debate) is expressible as a nested composition of these. The folder ships two more compositions that add no new shape: `workflow()` is a sequence whose step-to-step types the compiler checks, and `graph()` is a fixed DAG run level by level (parallel within a level, levels in sequence). Adding a fifth SHAPE would be a sign we're modelling the wrong abstraction.

### Decision 2: Each of the four shape compositions wraps ONE footprintjs primitive

| Composition | Footprintjs primitive | Why |
|---|---|---|
| `Sequence` | `.addSubFlowChartNext(...)` chain | Linear continuation — matches the builder's `Next` idiom |
| `Parallel` | `.addSubFlowChart(...)` siblings → `ChildrenExecutor` fork (`Promise.allSettled`). Each branch's `getSpec()` is mounted DIRECTLY — no wrapper, no nested executor. Per-branch errors surface via a `FlowRecorder.onError` listener that correlates by the engine-prefixed `stageId`. | `addSubFlowChart` (without `Next`) auto-forks siblings under a parent |
| `Conditional` | `.addDeciderFunction(...)` + `.addSubFlowChartBranch(...)` | decider picks one branch; `setDefault` guards fallback |
| `Loop` | outer chart + `.loopTo(...)` + `scope.$break()` | iterate body subflow; guard breaks out |

The other two use more than one mount: `workflow()` chains its steps with `addSubFlowChartNext`, and `graph()` mounts a level of several nodes as stacked `addSubFlowChart` calls (a fork) and a one-node level with `addSubFlowChartNext`, with one join stage between levels (`Graph.ts` header).

Compositions do NOT reinvent control flow — they're named, typed, event-emitting adapters over footprintjs's existing primitives.

### Decision 3: Symmetric builder API

Each of the four shape compositions follows the same shape:

```typescript
Composition.create(opts)
  .<member>(id, runner, ...)   // add children
  .<policy>(...)                // optional policy
  .build();                      // → Runner
```

Members:
- `Sequence.step(id, runner)` / `.pipeVia(fn)` — reads "step A, pipe via fn, step B"
- `Parallel.branch(id, runner, name?)` / `.mergeWithFn(fn)` / `.mergeWithLLM(opts)`
- `Conditional.when(id, pred, runner)` / `.otherwise(id, runner)`
- `Loop.repeat(runner)` / `.times(n)` / `.forAtMost(ms)` / `.until(guard)` — reads "repeat X, N times, for at most M ms, until guard"

Consumers learn one pattern and apply it across all four. `workflow(...steps)` and `graph({ … })` are plain functions, not `create()` builders.

### Decision 4: String-in / string-out Runner contract (the four shapes)

Each child of `Sequence`, `Parallel`, `Conditional` and `Loop` is a `Runner<{ message: string }, string>`. Input shape and output shape are uniform — **any Runner composes into any composition**:

```typescript
const pipeline = Sequence.create()
  .step('classify', classifyAgent)
  .step('review',
    Parallel.create()
      .branch('a', agentA)
      .branch('b', agentB)
      .mergeWithLLM({ provider, model, prompt: 'Synthesize:' })
      .build()
  )
  .step('respond',
    Conditional.create()
      .when('urgent', (i) => i.message.startsWith('URGENT'), urgentAgent)
      .otherwise('normal', normalAgent)
      .build()
  )
  .build();
```

No type gymnastics needed to compose — the uniformity IS the composability. `workflow()` and `graph()` break this contract on purpose: a step's or node's value reaches the next one unchanged (plain data only), and `workflow()` feeds a `string` result to the next step's `{ message }` (`Workflow.ts`, `Graph.ts` headers).

### Decision 5: Output piping between steps — via `sfOutput` TraversalResult

A runner's `.getSpec()` last-stage return becomes the subflow's TraversalResult. When mounted via `addSubFlowChart*`, the `outputMapper` receives that TraversalResult (the string directly, NOT scope state).

```typescript
outputMapper: (sfOutput) => ({
  current: typeof sfOutput === 'string' ? sfOutput : '',
})
```

This is the clean pattern — no `scope.result` side-channel needed. Every composition uses this same output-pipe mechanism.

### Decision 6: Loop always runs under an iteration budget

`.repeat(runner)` is required: `Loop.build()` without it throws. A budget is not: `Loop.create().repeat(runner).build()` succeeds and runs at most **10** iterations. The iteration count is clamped to 1..**500** (`lib/iterationBudget.ts` · `clampIterations`), so `.times(10_000)` runs at most 500 and never throws; runaway loops cannot happen.

Three budget axes:
- `.times(n)` — iteration cap (default 10; clamped to 1..500)
- `.forAtMost(ms)` — wall-clock limit, checked after each iteration
- `.until(guard)` — semantic exit predicate

Any one fires → `iteration_exit` emits with the matching `reason: 'budget' | 'guard_false' | 'break' | 'body_complete'` + `composition.exit` with `status: 'budget_exhausted'` when it was a budget that fired.

### Decision 7: All 4 core recorders attached internally

Every composition's `.run()` attaches all four: ContextRecorder, StreamRecorder, AgentRecorder, CompositionRecorder. Events from NESTED runners (e.g., an Agent inside a Sequence step) propagate to the outer composition's dispatcher via footprintjs's event channels.

Consumers subscribe ONCE at the outer runner and receive events from every nested depth.

### Decision 8: Parallel branches mount the runner's chart directly (no wrapper)

Each branch is mounted into the Parallel's chart via `addSubFlowChart(branch.id, branch.runner.getSpec(), branch.name, { inputMapper, outputMapper })` — the SAME pattern Sequence / Loop / Conditional use. There is no `RunBranch` stage and no nested `FlowChartExecutor` wrapping `branch.runner.run(...)`.

Why this matters (regression guards in [`test/core-flow/integration/parallel-subflow-composition.test.ts`](../../test/core-flow/integration/parallel-subflow-composition.test.ts)):

- **One `runtimeStageId` address space** — branch-internal stages share the parent executor's execution counter. No `#0` restart inside a branch.
- **One snapshot tree** — branches contribute to `executor.getSnapshot().subflowResults` directly. Domain consumers (Lens, audit, custom recorders) reach branch detail without crossing an executor boundary.
- **Recorder events flow naturally** — branch LLM/tool/stream events reach the parent's dispatcher through footprintjs's existing channels. The old `branch.runner.on('*', e => scope.$emit(...))` forwarding hack is gone.
- **Spec faithfully reflects runtime** — `Parallel.getSpec()` returns a chart where each branch slot IS the branch runner's chart, not a synthetic shim.

Per-branch error containment: footprintjs's `ChildrenExecutor` uses `Promise.allSettled` by default — a failing branch does not cancel siblings. A failed branch leaves no result for the merge. Parallel restores the per-branch error message via a small internal `CombinedRecorder` that listens for `FlowRecorder.onError` events and keys them by the first segment of `traversalContext.stageId` (e.g., `legal/call-llm` → branch `legal`). The merge stage reads from this map for both strict-mode aggregated error messages and tolerant-mode `BranchOutcome.error` strings.

Two refinements on top of that containment model (backlog #10):

- **Required branches** — `.branch(id, runner, { required: true })` marks a branch whose failure must reject the WHOLE run, even under a tolerant `.mergeOutcomesWithFn()` merge. When EVERY branch is required, the built chart's fork node (the seed/root — stacked `addSubFlowChart` calls fork from the builder cursor) carries footprintjs's `StageNode.failFast`, switching `ChildrenExecutor` to `Promise.all`: the first failure rejects `executor.run()` immediately, and `run()`/`resume()` re-attribute the raw rejection to its branch (plus a synthetic `composition.exit` `status:'err'` to preserve enter/exit pairing, carrying the same real `runId` as the enter). Re-attribution correlates by error IDENTITY: the recorder stores the ORIGINAL error object from `FlowErrorEvent.structuredError.raw` per branch, and the rejection is matched by reference first, bare message second — so attribution works for ANY error class (`TypeError`, provider-SDK subclasses like `RateLimitError`), not just bare `Error`. The per-branch error map is epoch-scoped per run: abandoned fail-fast siblings of a rejected run keep executing in the background, and their late errors are dropped instead of contaminating the next run's attribution. With a MIXED required/optional set, fork-level `failFast` stays OFF (it is all-or-nothing — an optional sibling's throw would also abort) and required failures are enforced at the merge join instead.
- **outputMapper error attribution** — FootPrintJS 16 and later report a failed mapper at the mount. Earlier engines can omit that event. Every branch records its first mapper failure with `wrapBranchOutputMapper(...)` before rethrowing. The recorder and wrapper share that first failure so the branch keeps the original message on every supported engine.

Two semantics to know when engaging all-required fail-fast:

- **Pause pre-empts siblings.** Under `Promise.all`, a branch that PAUSES (`pauseHere()`) settles the fork the same way a failure does — still-running siblings are not awaited before the run surfaces the `RunnerPauseOutcome`. The checkpoint reflects the paused branch; `resume()` continues from there, and a required branch failing AFTER resume is re-attributed exactly like on the `run()` path. Under the default best-effort fork, a pause is only surfaced after every sibling settles.
- **Nested mounting falls back to raw engine rejection.** Attribution and the synthetic `composition.exit` live on `Parallel.run()`/`Parallel.resume()`. When the Parallel's chart is MOUNTED into an outer composition (e.g. `Sequence.step('s', parallel)`), the OUTER runner's executor runs the chart: fork-level `failFast` still aborts the fan-out, but the rejection surfaces RAW (no `required branch 'x' failed` wrapping) and the nested Parallel's `composition.enter` is left without a matching `exit`. Pinned by `test/core-flow/scenario/Parallel-required-branches.test.ts` ("nested mounting limitation"); proper support would need a protocol for mounted children to contribute recorders + rejection decorators to the parent executor.

### Decision 9: `core-flow/` has zero LLM dependency

Every file in this folder depends only on: `footprintjs`, `../core/runner.ts`, `../core/RunnerBase.ts`, `../recorders/core/*`, `../bridge/eventMeta.ts`, `../core/terminalVerdict.ts` (a run's terminal verdicts, their error classes and the outcome protocol — no runner, no LLM code; Decision 11), and `../core/providerIntervention.ts` (the shared accepted-response admission for Parallel's merge). **Never imports from `../core/LLMCall.ts` or `../core/Agent.ts`**.

This is enforced by convention (no import paths cross the line). Compositions take `Runner<T>` generically — they don't know or care whether a child is LLM-backed. That makes them trivially testable with pure-function runner stubs.

### Decision 10: a composed message is marked — for the runner that reads the mark

A step after the first of a `Sequence` or a `workflow()`, every `Loop` iteration after the first, and every `graph()` node that is not a root (a `join` node included) is handed ANOTHER runner's output as its message. Another model's words must never count as "the person said it" (the inputs layer's declared sources check a quote against the person's messages), and only the composition knows where the message came from. So these mappers pass `messageFrom: 'composed'` (`../core/messageFrom.ts` · `composedInput`; a `workflow()` / `graph()` structured hand-off is marked whole, a `messageFrom` it carries overwritten) — and `Parallel`, `Conditional` and a nested `Sequence` / `Loop` pass it on to the child they hand their OWN message to when they were handed a composed one, while `workflow()`'s first step and `graph()`'s roots receive the composition's whole input, the mark included. The mark goes ONLY to a runner that reads it (an `Agent` armed with declared sources — `.findings({ argumentSources: true })` or `.inputsLayer({ argumentSources: true })` — or with a time reader — `.time({ reader })`, which reads only a person's words — or a composition holding one — `readsMessageFromIfAny`): every other composition hands its children the input object it always did, byte for byte. The registry is a leaf in `core/`, so this folder still imports no LLM-backed runner. Pinned by `test/core/messageFrom.test.ts`.

### Decision 11: a child reads its own outcome, and a child that ended on a terminal verdict is a FAILED child

An `Agent` ends some runs on a record in its state instead of a throw — a reliability fail-fast, a policy halt, a denied message (input or output), an answer-validation refusal, an evidence-rails refusal, a missing sign-in — and only its own run boundary (`Agent · finalizeResult`) raises the typed error. A composition mounts the agent's CHART, so that boundary never runs: until this was fixed the composition carried on as if the child had answered — `Sequence.step('a', agent).step('b', next)` ran `next` on an empty input and returned ITS answer.

A mount hands its outputMapper the chart's RESULT, or — when the chart returned none — the child's whole state, and only the child knows which is which (a validated agent answers with an OBJECT, which read as state looked like a refusal). So the child's own runner reads it (`../core/terminalVerdict.ts` · `ReadsItsOwnOutcome`; `Agent · outcomeOf`): its ANSWER from a result, a verdict ONLY from state, with the one translation its own boundary uses. `childOutcome.ts` asks it; a runner that does not read its own outcome hands back its result as the answer, as it always did. Each composition then fails the way it fails for any child:

- `Sequence`, `workflow()`, `Conditional`, `Loop` hand a child's error on as it is, so they carry the verdict onto their own state (`carryVerdict`, landed whole) and raise the child's own error — same class, message and payload (`raiseChildVerdict`) — before anything else runs: the next step's hand-off (its inputMapper), or `Finalize` / the Loop's `Guard` after the last. A `workflow()` step never hands the failed agent's state on as the next step's input.
- `Parallel` and `graph()` report failed children themselves, with the child's error (`childError`). Both remember it and land nothing, so the merge or the level join names the branch or node, on every supported engine and in a mounted composition too. A merge that accepts a failed branch notes the branch and the kind of error on its own step (`failedBranches`), so the finished run still shows it. The error's text stays out: it can hold what the app hides in the record. Only a `Parallel` whose branches are all required throws it as well: on FootPrintJS 16 and later its fork stops at once and `run()` names the branch.

An answer travels as the answer: a validated agent's text reaches the next step, the merge and the graph's results (it used to arrive as `''`, or as the object).

```ts
const pipeline = Sequence.create().step('draft', agent).step('send', sender).build();
await pipeline.run({ message: 'hi' }); // agent halts on a policy → rejects: PolicyHaltError; `sender` never runs
```

Every runner hands a `{ signal }` to its stages too (`../core/runEntry.ts` · `nativeEntryFor`), so an agent inside a composition sees the run's abort and never retries a cancelled call.

Pinned by `test/core-flow/composed-terminal-verdicts.test.ts`: every verdict × every composition × all three `reactMode`s against the standalone agent, the delivered answers (validated pass, observe, rails grounded) against the standalone answer, and an abort inside Sequence / Parallel / Loop. **Known gaps:** the error carries no `snapshot` (the composition's executor is still running when it is raised; the standalone fail-fast error carries the agent's); and a `Parallel` or a `graph()` says `unknown error` in two cases, because only its own run, in one leg, hears why a branch threw: for a branch that throws (a composition, or an agent whose provider failed), when it is mounted in another composition, or when a branch beside that one paused and the run was resumed. On FootPrintJS 14 and 15 the second case is also there for an agent that misses its sign-in, when every branch is required: the first failure ends the fan-out before the verdict lands, and these engines let the pause win. At a host a plain question (`askHuman`) can stay open then: one in that other branch, and one that the failed branch asked before its sign-in was found missing.

A missing sign-in (`'tell-model'`) is a verdict without its link and without the provider's session id. The link is a bearer capability, so neither enters state: they wait beside the composition's run (`../core/memberRun.ts` · `signInLinksOf`), and the raised error picks them up there. `Parallel` and `graph()` hand the error on as the `cause` of their own, before the error of any other failed child (`failedChildren`). They also keep the verdict on their own state (`childSignIns`), so they can name it after a pause, without the link.

**The reason of a refusal can be hidden** (`redact` on the member). The report of a `Parallel` or a `graph()` quotes it, in another stage, where the policy's names do not match. The engine hides the text of an error when the stage that throws it read something hidden, or something made from it. So a refused child lands a mark with the KIND of its refusal (`childRefusals`, `landVerdict`), which is hidden when the refusal is, and the report's stage reads it before it throws (`failedChildren`). A merge that goes on without its failed branches reads it as well, because the app's function can throw what it was told (`readRefusalMarks`). The caller of a composition that runs by itself still gets the whole error. A composition around it gets the hidden form, as it does from a `Sequence` or from a child that throws: without a `cause`, so without the link of a sign-in that another branch missed. A `graph()` of one node hands the inner error on whole, without a sentence of its own. An error of the app's own merge function is hidden in the same way, because the engine hides every error of a stage that read the mark. The text with which an agent stops for a denied message or a permission names the stop and not the reason, because every recorder gets it (`onBreak`). Pinned by `test/core-flow/security/hidden-refusal.test.ts`.

### Decision 12: a composition's records are covered by its members' redaction

A composition runs its members as subflows of ONE executor, so a member's
`Agent.create({ redact })` cannot reach the member's records on its own. Each
composition ADOPTS its members' declarations at construction
(`redaction/declared.ts` · `adoptMemberRedaction`, after
`readsMessageFromIfAny`) and its one run applies their union
(`RunnerBase · prepareRunRedaction`): what any member keeps out is kept out of the
composition's snapshot, events and recordings. A composition relays its members'
words under its OWN keys (`current`, `results`, `branchResults`, `graphInput`),
which no member names — `conversationRedaction()` names them, so a member
declared with it keeps the relay out too.

```typescript
const reviewer = Agent.create({ provider, model, redact: conversationRedaction() }).build();
const pipeline = Sequence.create().step('draft', drafter).step('review', reviewer).build();
// The pipeline's run is covered by reviewer's policy (adopted); drafter's words
// relayed under `current` are kept out too.
```

### Decision 13: every member runs for the run that mounted it — never for its instance

A composition mounts each member's chart in ITS OWN executor; the member's
`run()` never runs. So nothing a member instance holds may decide whom a run is
for: an Agent instance shared by every run of a composition holds `'pending'`
(never run on its own) or its last direct caller — another person. Before this
rule, two users of one `Sequence` shared one memory under conversation
`'pending'`, and a member's tool could be handed an earlier caller's identity.

The rule (`core/memberRun.ts`): the OUTERMOST composition's `run()` OPENS one
run — the caller's `identity` (`run({ message, identity })`, or `input.identity`
for `workflow` and `graph`), and THIS run's id — in that module's private
registry, and passes only an unguessable LINK to it in its input. Each
composition's seed resolves the link and keeps the run in its state
(`memberRun`); its input mappers hand the link to every member that reads it
(`readsParentRun`: an Agent, and every composition, which hands it on —
nesting included). The run is released when `run()` returns and re-opened from
the checkpoint by `resume()`. A `parentRun` that is not a live link — a
run-shaped object, a made-up token, the link of a run that has ended — is
refused (`ParentRunRefusedError`): nothing outside the engine can name the run
a member serves, and an `identity` in a member's input never outranks it (a
`workflow` or `graph` step's input can be an earlier step's output). Nor does a
member read what its INSTANCE keeps for its own next run: a `continueFrom` /
`resumeOnError` hand-off is consumed only by the agent's own run, and
self-explain evidence is served only inside the run the instance is serving. A member
Agent runs under the caller's identity, or this run's own `{ conversationId:
runId }` (recorded `runIdentitySource: 'composition'`), and its tools read
`ctx.identity` / `ctx.runId` from the run, not the instance. Per-run input is
the carrier because it is the one thing two overlapping runs cannot share.

An Agent tells its own run from a mount by the scope it was given (its own
executor marks every scope it makes), and a mount that no run reached — no
`parentRun`, no `identity` in its input — is refused by name
(`MemberIdentityError`), never filed under a placeholder. Other runners are
handed the input they always were.

```typescript
const flow = Sequence.create().step('support', supportAgent).build();
await flow.run({ message: 'where is my order?', identity: { tenant, principal, conversationId } });
```

## Events emitted

| Composition | Events |
|---|---|
| Sequence | `composition.enter`, `composition.exit` |
| Parallel | `composition.enter`, `composition.fork_start`, `composition.merge_end` (per merge), `composition.exit` + if `mergeWithLLM`: `stream.llm_start` / `stream.llm_end` |
| Conditional | `composition.enter`, `composition.route_decided` (with chosen branch + rationale), `composition.exit` |
| Loop | `composition.enter`, per iteration: `composition.iteration_start` + `composition.iteration_exit` (reason: body_complete/budget/guard_false/break), `composition.exit` |

All flow through the same dispatcher — consumers subscribe with `agent.on('agentfootprint.composition.*', handler)` or via the typed `.on(<exact type>, handler)` form.

## When to add a new composition

Very rarely. The four primitives cover all control-flow shapes from programming language theory; the six compositions here are those four plus `workflow()` and `graph()`, which add typing and scheduling, not a new shape. Before adding a seventh, verify the behavior can't be expressed as a nested combination of the existing ones. If you truly need one:

1. Confirm it represents a control-flow shape NOT expressible via nesting of the existing four
2. Wrap exactly ONE footprintjs builder primitive, as the four shapes do (`graph()`, a scheduler over levels, is the one exception)
3. Emit `composition.*` events via `typedEmit`
4. Return a `Runner<{ message: string }, string>` implementation, as the four shapes do
5. Attach all 4 core recorders internally in `.run()`
6. Document the wrapped footprintjs primitive + the symmetric builder API
