**Mixed** — the Agent's chart builders sitting beside the composers and folds
the walk calls from inside its stages.
Map: `buildAgentChart.ts`, `buildDynamicAgentChart.ts` (with `llmCallReads.ts`,
the records that cross into its `sf-llm-call` boundary), `buildAgentMessageApiChart.ts`, `buildMessageApiChart.ts`, `buildCacheSubflow.ts`,
`buildToolRegistry.ts`, `AgentBuilder.ts`, `skillGraphDeclared.ts`,
`skillBrains.ts`, `types.ts`, `watch.ts` (the type for `.watch()`), `selfExplainPort.ts` (the seam `.selfExplain()` plugs into:
the trace toolpack registers there, since the agent may not import it).
Walker: `assistantReplay.ts`, `toolDispatch.ts` (with `innerCallArguments.ts`, the
one copy an inner call takes of its arguments, and `innerCallOuter.ts`, the outer
call's hold on it: ended with `execute`, and a halt it carries back),
`validators.ts`, `act.ts` (the five moments it is keyed on are `lib/moments.ts`).
Trace: `runManifest.ts`, `integrityFindings.ts`, `toolSecurityEvents.ts`.
Fold: `memoryRecallInjections.ts`, `toolsFromActiveSkill.ts`, `placedTickets.ts` (did the
library place this result), `emptiness.ts` (which
artifact-placed results hold no rows — the coverage primitives it reads are
`semantics/coverage/`; the tool-result envelope grammar is `semantics/toolEffects.ts`).
Lens: `selfCallNotice.ts`, `stagedRefs.ts` · `stagedRefsNudgeLine`,
`presentTool.ts`, `outputEnforcement.ts` · `buildCorrectiveTurn`,
`repeatedCall.ts` · `noteFor`, `resultCeiling.ts` · `applyResultCeiling`,
`toolResultCap.ts`.

`sourceContract.ts` is the pure shared projection of native source grammar:
actual ASK schemas, accepted-origin hints, current-cohort instructions and
minimal error data. Admission and correction lifetime remain in `arguments/`;
the marker describes a schema projection and grants no source authority.

## What it reads / what it writes

- The chart builders own the outputMappers that publish the loop's shared facts:
  `activeInjections`, `currentSkillId`, `stepPointer`, `dynamicToolSchemas`
  (`buildAgentChart.ts` · `SUBFLOW_IDS.INJECTION_ENGINE` and
  `buildAgentChart.ts` · `SUBFLOW_IDS.TOOLS`, on their `outputMapper`s).
- `placedTickets` — the receipt of the placement tickets the library issued in
  this conversation, one `{ toolCallId, ref }` each; a call id a provider
  reuses keeps every ref minted under it. Written by
  `stages/toolCalls/execution/artifactsOperations.ts` · `placeResults` (and by
  seed, `stages/stagedRefsNudge.ts` · `seedStagedRefs`: `[]` beside
  `toolWantsByName`, plus the tickets a continued conversation carries as
  `AgentRunCheckpoint.placedTickets`). Its one reader is `placedTickets.ts` ·
  `isIssuedTicket`, asked by `stagedRefs.ts` · `findStagedRefs` (whose callers
  `stages/stagedRefsNudge.ts` · `stagedRefsNudgeFor`,
  `stages/evidenceRecheck.ts` and `time-travel/servedView/requestOnly.ts`
  hand it the committed value) and by the declared-sources check, through
  `honesty/sourceCorpus.ts` · `placedByLibrary` (handed the receipt by
  `honesty/sourceInputs.ts` · `sourceInputsOf`). Any tool can return
  `{ placed: true, ref: "…" }`, so the shape never says the library placed it.
  A conversation stored or paused by an earlier version has no receipt and
  none of its tickets is named. In the grouped chart the key crosses into
  `sf-llm-call` (`llmCallReads.ts` · `llmCallReadsInto`).
- The Lens files read only what they are handed, plus `scope.hiddenSkillIds`
  (owner: `../../injection-engine/buildInjectionEngineSubflow/gather.ts` · `hiddenSkillIdsOf`,
  published by the engine mount's `outputMapper`) where they name skill ids.

The Route decider also writes `answerGuarantee` on the turn it picks `final`
(9.100.0): `'native'` when the provider decoded the answer under the schema's
structured-output format (default `strategy: 'auto'` when supported, or explicit
`'native'`; `nativeOutputFormat.ts`),
`'tool-forced'` when the provider was forced by name through the
output schema's synthetic tool, `'checked'` when the schema parsed a
generated answer, `'none'` when there is no schema — how the answer's shape
was secured, beside `answerValidation`, which is about its content.

Automatic output uses `supportsAutoNativeOutputSchema(model)` as positive model knowledge. Unknown Anthropic names, opaque aliases, older unsupported models and custom providers without that declaration use instructions plus local validation. Explicit `strategy: 'native'` retains its forward-compatible capability policy; `strategy: 'instruct'` opts out of the changed default. No API error causes an automatic format downgrade.

Both chart builders select Final input through `stages/breakFinal.ts`'s
`finalBranchInput`. The runtime-only private-selector carrier is omitted before
value access; ordinary state values are still read through native mapper
tracking before writable Final fields are discarded. This preserves caller
secrecy without letting metadata primitives taint unrelated public facts.

## The one law here

A builder declares; it must not decide. Anything that has to be true AT a
moment is composed in `stages/`, where the moment is.

## Every library-composed correction is past-anchored and names no destination (9.113.0)

**A sentence the library composes to correct the model's course — a refusal,
a denial, a settlement, a nudge — states past facts about one finished event,
names that event, and never names where to go next.**

**Why.** A correction lands on a `role: 'tool'` result or an injected turn, so
it is not read once: it is composed on one call and re-read on every call after
it for the rest of the turn, the tool-less wrap-up included. A present-tense or
forward-looking clause is "a prediction that outlives its own evidence" — the
canon's second Lens law (`docs/design/map-walker-trace-fold-lens.md` · "The two
Lens laws, as they apply here"). A named destination — "call X first", "propose
it again", "read skill Y" — is an order: a later call's wire, budget or posture
can refuse it, and the model obeys it anyway. `selfCallNotice.ts` ·
`selfCallNotice` is the worked example: every clause is past tense about "that
call", and it names no skill to go to. The present tense has its own owners,
recomposed for every request — the tool list and the `read_skill` description
— so the two cannot disagree.

**How.** Three checks, each one a reader can make:

1. every clause is past tense about one finished event;
2. that event is NAMED — "that call", bound by the opening clause, or "call
   'c2' to 'collect_input'" — never pointed at ("this call", "the call you just
   made", "now");
3. no clause names a destination: no tool to call, no skill to read, no call to
   propose again. Reporting what a finished call held is a past fact, not a
   destination — `stages/toolCalls/helpers/dispatchRefusals.ts` · `unknownToolResult` lists the names
   that resolved on that call and directs nothing.

A new correction is registered as a row in `test/modelFacingSurfaces.test.ts`
(`stages/README.md` · "Every model-facing sentence this stage composes is
REGISTERED"): the row composes its REAL output and the checker
(`test/helpers/modelFacingClaims.ts`) reads it at the persistent lifetime. The
checker is a partial net, not a proof: its `BANNED_CLAUSES` catch some
present-tense and pointing shapes (checks 1 and 2) — "is not executed" passes
it — and check 3 is a reader's. So the row's `reaches` markers pin the anchor,
and a sentence's exact wording is pinned in its own scenario suite
(`test/core/scenario/batch-pause-settlement.test.ts` pins the example below
word for word). Older sentences are not all registered; the ones the scan
catches that break the law are named in `test/modelFacingScan.test.ts` ·
`LEDGER` as `unrepaired` — a work list, not a pardon. Two more are known and
sit in neither list: the `askPolicy: 'refuse'` denial in
`tools/runChain.ts` · `runToolChain` ("there is no pause here to carry
that ask" — present tense), and the author's note closing the 9.86.1
resumed-call refusal in `stages/toolCalls/resume/ask.ts` ("Keep one gate for this tool:
…" — a destination). Neither is reworded yet: that changes the bytes of every
run that meets them.

```typescript
// stages/toolCalls/batch/settle.ts · notDispatchedResult — the batch settlement (9.113.0)
notDispatchedResult('fetch_invoices', { toolName: 'collect_input', toolCallId: 'c2' });
// "Tool 'fetch_invoices' was not executed on that call: the run paused on call
//  'c2' to 'collect_input', earlier in the same batch, and resumed without
//  executing the calls that followed it in that batch."
//
// "The run paused ON call 'c2'", not "call 'c2' paused the run": on the
// middleware-ask and credential-consent doors a gate paused the run at that
// call, not the call itself.
//
// Not the design draft's tail — "…the batch paused before it; propose it again
// if still needed". "Propose it again" is an order about a later call, and
// whether the call is still needed is the model's to judge from the facts.
```

## Files

`providerTargets.ts` selects declared reliability transports for capability
checks: a nonempty list replaces the default, an absent/empty list keeps it.
`thinkingSupport.ts` checks those pairs and the existing skill/escalation brains.
The run-start injection check and `stages/deliver.ts` use the same role rule for
every listed provider. A runtime-only memory recall cannot enter history with a
role a later retry target would discard. Content and placement checks retain
their existing owners; no provider list changes no delivery bytes.

`assistantReplay.ts` carries provider-owned replay evidence when an assistant
message is written: tool calls, schema corrections, step nudges and accepted
final replies. It does not judge or regenerate that evidence. `callLLM` owns
the latest-response lifetime, clearing prior raw thinking and replay only
when a later response omits them. `Agent.checkpoint()` takes the accepted text
and current metadata from live state, not the redacted observation; JSON
restart and follow-up keep both. An empty terminal reply can still carry proof
that a provider turn finished. A denied or paused run gains no final reply.
No-replay providers gain no replay state key or message field.
The existing run checkpoint tracker retains only explicit thinking-retirement
patches before transport. Both checkpoint readers apply those patches to their
own histories, including after a failed grouped child stage; they never adopt
that stage's partial tool results, output or iteration state. The patches reset
for each run/resume and use the same identity matching as live history.
Internally `llmLatestReplay` is an optional one-element tuple, unwrapped by
the helper at message writing. The grouped chart's `ArrayMergeMode.Replace`
replaces top-level arrays but deep-merges objects; the tuple makes each proof
atomic, so a previous layout or binding cannot survive inside a later proof.

`../../tools/toolArgsValidation.ts` owns the supported schema rules and correction text.
`stages/toolCalls/access/argumentValidation.ts` · `argumentRefusal` applies the Agent's mode and emits
the existing invalid-arguments event at initial and resumed admission, before
artifact resolution and credentials. A middleware approval is not schema
approval. In warn mode the resumed admission can emit another warning.
`toolDispatch.ts` · `agentToolDispatch` enforces the same rules on inner calls
where a model call meets them — after the permission check, the argument rules
and the middleware chain (`stages/toolCalls/access/innerCallGates.ts`), before the
skill-read question, the check-in and `wants` refusals, context and credentials;
it throws the shared correction without inventing a model call or a separate
validation event. Arguments that are not an object are refused with the same
correction before any gate is asked (`innerCallArguments.ts`). Raw `Tool.execute` stays caller-governed.
The validator remains a documented subset, not a full JSON Schema engine.

When an outer tool returns, its handle closes to new admissions. The outer call
waits for any checker still deciding about one of its inner calls, up to the
run's cancellation. A halt retained during that wait still ends the run.
Retaining a halt aborts the signal of already-entered inner tools. Tools must
honor that signal to stop their own work.
An inner call made while its outer stage is open leaves a row, and after that
stage commits the caller receives refusals without a row.

`toolSecurityEvents.ts` binds the current tool call's id and iteration once,
then stamps existing permission and credential events through `typedEmit`.
Normal dispatch, resumed dispatch and nested `ctx.tools` pull failures use
the same facade. It copies only those two scalar identifiers; it never reads
scope, judges policy, stores a second ledger or reconstructs a call from event
order. Permission checks and credential requests stay in `stages/toolCalls/access/toolPermission.ts`.
Nested calls use their existing inner id, and an old or caller-emitted event
with no correlation stays uncorrelated. This does not solve commit placement
under deferred observation or sanitize provider-authored failure text.

See the role lists above; `types.ts` holds both the public agent types and the
internal ones the stages share.

`assistantReplay.ts` reads only its owned replay/thinking carrier through the native
value port and detaches those fields before appending assistant history. Reactive
proxies never enter frozen callback views; the unsafe whole-turn guard stays closed.
