**Mixed** — the ReAct loop's stages, and the split is per FILE, not per section.
Walker (cursor moves and guards): `seed.ts`, `pickEntry.ts`, `routeTurn.ts`,
`window.ts`, `deliver.ts`, `route.ts`, `outputRetry.ts`, `reliabilityExecution.ts`,
`prepareFinal.ts`, `breakFinal.ts`, `finalBranch.ts`, `toolCallShape.ts` (batch bounds),
`toolResolver.ts` (implementation lookup), and `searchCoverage.ts` (result identity
and coverage). `toolCalls/` owns dispatch and has its own module map.
Lens (model-facing text): `callLLM/prepareCall.ts` assembles the request. `toolCalls/helpers/`
composes dispatch and skill refusals. `toolCalls/batch/settle.ts` composes
settlement results. `stepNudge.ts`, `evidenceRecheck.ts`, `wrapUp.ts`, and
`outputRetry.ts` compose corrections after Route chooses the branch.
Map: `finalStageContract.ts` describes the arms that mount the final stage.
Trace: `routeIntegrity.ts` files the integrity evidence prepared by the checks.
This folder holds the library's densest set of model-facing composers, which is
exactly why it may not claim one role: `Walker` on line 1 would let five Lens
files inherit a word that says they compose nothing. The 9.86.0 sections below
state the Lens laws in full; the role word is new, the laws are not.

# `src/core/agent/stages/` — the ReAct loop's stage functions

`argumentParties.ts` owns the private argument-pause batch binding. It captures declared
parties, admits the selected native checkpoint leaf, and reinstalls one validated map
for the existing resolver before tool discovery or dispatch. `argumentAsk.ts` retains
that binding until batch completion; it never stores executable tools. Regression
coverage extends the existing `test/core/agent/resume-party-consistency.test.ts` suite.

One file per stage of the Agent chart, mounted by `buildAgentChart` /
`buildDynamicAgentChart` (never imported by consumers):

| file                                     | stage                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seed.ts                                  | run-start state seeding (history, counters, injection arrays; restores the conversation's skill cursor under `continuity: 'conversation'`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| seedIdentity.ts | WHO the run is for (`seedRunIdentity`): an explicit identity wins, else a member's composition run, else the session as the conversation, else the run itself; commits `runIdentity`, `runIdentitySource`, `memberRun` (members only) and `runSessionId` |
| pickEntry.ts                             | off-loop entry scoring for `.entryBy()` skill graphs (subsumed by routeTurn.ts on cascade graphs)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| routeTurn.ts                             | the turn-start routing cascade (SG-C): rules → classifier/scorer → menu, continuity judged, verdict on `scope.turnRoute` + `skill.turn_routed`. Mounts in PickEntry's slot under the SAME id (`STAGE_IDS.PICK_ENTRY`) only when the graph runs the cascade (`classify` or `continuity: 'conversation'`). 9.19.0: the tier-3 DECIDER arm — `SkillGraphOptions.decider` resolves an outstanding menu ∪ {stay} out-of-band via `constrainedEnumPick` (`by: 'decider'`, the sanctioned rails resolver); a decider-RESOLVED verdict (move or stay) writes the scope `TurnRoute` WITHOUT `offered` while the event keeps the full set                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| window.ts                                | `.window()` compaction (loop head when configured)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| deliver.ts                               | messages-slot delivery (role-checked, sequence-checked)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| callLLM.ts                               | Wires one native call stage through request preparation, provider execution, intervention admission and accepted-response capture.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| callLLM/prepareCall.ts                   | Request assembly and receipt. 9.19.0: ONE `brainFor(nextSkillCursor ?? currentSkillId, skillEscalated)` consult at the top — the cursor picks the brain; precedence escalation > skill brain > `.configure()` > build default; `llm_start.brain` stamps the winning rung (absent = the agent's own config answered)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| callLLM/executeCall.ts                   | Provider invocation, streaming, forced-output normalization and the existing reliability policy; terminal intervention bypasses output repair and resend.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| callLLM/acceptResponse.ts                | Commits usable response fields and the existing wire, argument and tool-choice checks.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| route.ts                                 | Routes to one of seven branches. [`willDispatch`](routeDispatch/willDispatch.ts) admits tool calls within the current iteration and policy limits. Pending calls at the iteration cap can trigger the mounted wrap-up branch. A candidate answer can go to output retry, step nudge, evidence recheck, or the typed negative-claim recheck. Findings admission and host output policy can refuse the answer. Final captures accepted output and persists memory. Armed checks can file committed witness rows with the turn stamp.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| routeEarlyStop.ts                        | what Route does when a LIMIT cut a turn short: the early-stop record (`stoppedEarly`, `cost.limit_hit`, `agent.budget_exhausted`, the empty-answer warning), the wrap-up test (`wantsWrapUp`), the settle step every decider calls on `final` or `wrap-up` (`settleWrapUp`) and the wrap-up rationale                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| toolCalls/                               | `index.ts` composes the pausable handler. `execution/dispatchCall.ts` dispatches a fresh batch call and `execution/initialInvocation.ts` owns its invocation. `execution/resumedInvocation.ts` and `access/resumedAdmission.ts` share policy rechecks for check-in, ask, and credential resumes that wait for entry. Plain input resumes land the answer for a call that already entered.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| toolCalls/routing/readSkillRoute.ts      | Gates `read_skill`, including re-engagement, self-call and activation.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| toolCalls/routing/stepsOperations.ts     | `applyStepReturn` advances or holds the current step using `stepOutcomeOf`. `applySkipStep` records an explicit skip and follows the plan's `onSkip` policy. `noteSkillRefusal` feeds escalation from skill refusals.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| toolCalls/routing/effectsOperations.ts   | Judges declared transition proposals and instruction leases. The injection engine owns lease tenure.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| toolCalls/evidence/coverageOperations.ts | Recognizes coverage and absence on unwrapped content before the result ceiling, files their evidence and derives the delivered status.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| outputRetry.ts                           | `.outputSchema()` re-ask branch                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| outputAdmission.ts                       | pre-capture guard for an output-governed final branch. Consumes Route's refusal flag without walking the policy again; breaks before the selected composer, final events and memory writes. `prepareFinalFor` binds the declaration, and `captureTurnPayload` releases the captured answer once on acceptance. Raw audit state is not erased.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| stepNudge.ts                             | the unfinished-steps teaching re-ask (9.18.0): appends the premature answer + the nudge, once per turn, loops like SchemaRetry                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| evidenceRecheck.ts                       | the evidence correction (9.35.0): names the values that appear in no tool result back to the model, once per turn, loops like SchemaRetry. Mounted only under `posture: 'guard' \| 'rails'`; the check itself lives in ../evidence/. Under an enforcing answer validation it also writes `toolsOffAfterRevision`: the revision and every later call are served no tools and dispatch none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| reliabilityExecution.ts                  | in-loop reliability rules                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| prepareFinal.ts / breakFinal.ts          | final answer + `$break`. ONE body (`captureTurnPayload`), several entry points, all mounted in place of `prepareFinalStage` (same id, same position) and chosen in ONE place both builders call (`prepareFinalFor`): `prepareFinalWithLimitsStage` folds the run's declared coverage into the answer first, only under `.limitsTravelWithTheAnswer()` on a PROSE answer; `prepareFinalWithLimitsAsDataStage` is that option on a TYPED answer (`.outputSchema()`) — the answer is left as the model sent it and `turn_end.answerCoverage` projects the committed `answerCoverage` (JSON + prose is not JSON); `prepareFinalWithAnswerLayerStage` is every combination on an agent with the answer layer (honesty layer 4) — the same captures, plus `turn_end.answerAssessment` from the layer's stage one stage earlier and, under its line arm, the standing line appended to a prose answer (the line then owns the "Assumed" sentence). The answer is a PARAMETER because `llmLatestContent` is a read-only input to this branch subflow — the capture is the only place `finalContent`, `newMessages` and `turn_end` can be made to agree |
| finalBranch.ts                           | the Final branch of both chart builders: PrepareFinal, the memory writes, BreakFinal. Its last stage hands over no answer when a mounted agent misses a sign-in (`../missingSignIn.ts`), so its composition ends with that error |
| timeLayer.ts                             | the time layer's half of seed and ToolCalls (`.time()`): the clock stamp, the reading of the person's words, the dispatch moment (the `call` row, the drift redraw, `ctx.time`) and `clock-on-resume`. The redraw comes back as a function too, so the record's copy of the arguments gets the same one and `tool_end.changedArgKeys` names `start_time`/`end_time`, the keys the tool ran with, not the dropped `window`. Loaded through `import()` ONLY when the agent armed `.time()` — seed's `fileTime`, ToolCalls' two dispatch sites and two resume entries — so the resolver and the conversions are not on the graph `import { Agent }` loads (the optional-family law of docs-next's site budget; pinned by `test/trace-toolpack/browserGraph.test.ts`). A plain seed returns before the import and stays synchronous                                                                                                                                                                                                                                                                                                                |
| timeLineage.ts                           | this turn's time spellings by lineage for the evidence gate (`timeLineageOf`, step T7): the recorded windows' `said` and `derived` spellings (`time/forms.ts`), the values filled from a window (`route.ts` · `isWindowFillRow`) and the served time line. Loaded through `import()` by Route's judging deciders and the tool-calls stage's dispatch moment ONLY under `.time()` (`turnExempt.ts` · `loadTimeLineage`) — it re-resolves recorded readings, so the resolver stays off the graph `import { Agent }` loads                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| stagedRefsNudge.ts                       | the staged-refs nudge's stage half: seed's record inputs (`seedStagedRefs`: the `wants` declarations and the ticket receipt), the empty receipt on an armed resume of an older checkpoint (`resumeStagedRefs`) and CallLLM's line for one request (`stagedRefsNudgeFor`, which records `agentfootprint.agent.grounding_nudged`). The join and the sentence stay pure in `../stagedRefs.ts`; the rebuild reads the same committed keys                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| turnExempt.ts                            | THE exempt set of this turn (`exemptForTurn`): the person's message, the app's text, this turn's declared defaults, the batch ask's answers and the time the person said. One builder for both moments the evidence gate judges at — the answer (`route.ts` · `judgeEvidence`) and the contingent check's dispatch moment (`toolCalls/evidence/towers.ts` · `towersFor`) — handed one arm by `../runtime/routing/exemptArm.ts`, so a value the person answered is exempt at both                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| answerValidation.ts                      | `withAnswerValidation` — the Route decider decorator that runs `.answerValidation()` on the terminal decision and commits its report (`answerValidation`, `answerValidationBlocked`); a prior refusal files an `unverified` report without running the callback. Under `agentChecks` it also builds the agent's own rows (`answer-validation/agentChecks.ts`): the `.claims()` contract and the evidence gate (its judge, from `answerEvidence.ts`), both judged on the exact candidate it delivers — never on the draft Route judged. Under typed negative claims it can turn Route's `'final'` into `'negative-recheck'`, so it holds Route's `route_decided` and announces the branch taken (`routeAnnouncement.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                        |
| routeAnnouncement.ts                     | one `route_decided` per iteration, naming the branch TAKEN when a wrapper around the Route decider can still change it: the wrapper holds the decider's announcement for its scope (a per-scope `WeakMap`, the `RAILS_REFUSED` precedent) and releases it as said, or its own in place of it — `'negative-recheck'` instead of `'final'`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| answerEvidence.ts                        | the evidence gate as a JUDGE bound to the run's evidence, handed within the one Route stage from `route.ts` · `judgeEvidence` to `answerValidation.ts`, which asks it of the candidate it delivers (a verdict on the draft is never reused) — a per-scope `WeakMap` (the `prepareFinal/capture.ts` · `RAILS_REFUSED` precedent), never state; read only when that Route stage answers `'final'`, and taken once (the corpus the judge holds is released as it is read)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| answerCoverage.ts                        | `withAnswerCoverage` — the Route decider decorator (the `answerValidation.ts` · `withAnswerValidation` precedent) that commits `AgentState.answerCoverage` (`../../../semantics/coverage/answer.ts` · `coverageOfAnswer`, and under the inputs layer's arm this turn's assumed values, `../arguments/serve/assumed.ts` · `assumedLinesFor`) on the terminal decision, for a typed answer under `.limitsTravelWithTheAnswer()` only, and only when a tool declared something or a value was assumed. On the main chart because the Final branch cannot write back — which is also why it stayed here when the answer layer arrived at the head of that branch                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

## Tool-result wiring (9.16.0)

Assistant messages carry replay evidence at their existing writers, through
`../assistantReplay.ts`: `toolCalls`, `outputRetry`, `stepNudge` and
`prepareFinal`. The latter keeps the accepted text, even when output policy
edited it; it never restores raw text to make a signature match. `callLLM`
stamps only the current response's evidence and clears stale raw thinking and
replay on later responses that omit them. A draft that a branch never placed
in history (`evidenceRecheck`, `wrapUp`) is not added merely to retain metadata.

`toolCalls` maintains TWO scope keys as each result lands (collect during
traversal — a pause mid-batch commits the partial batch, resume paths append):

- `lastToolResult` — the last result; unchanged contract, kept for every
  existing reader (context-bisect's proximate-tool key among them);
- `toolResults` — EVERY result of the iteration's batch, in call order with
  `toolCallId`, reset at dispatch start. This is what `on-tool-return`
  triggers and skill-graph routes read (via the injection-engine mappers), so
  a parallel batch routes on all its calls, not only the last.

The initial result finalizer and resumed result doors call `capResults` before
settlement. Their regular `tool_end` brackets stamp `entered` from the execution
outcome. The batch settlement bracket covers the calls it settles before dispatch.

The batch settlement (9.113.0) is NOT a dispatch path and writes neither key.
When a call pauses mid-batch, every resume path settles the calls after it
(`toolCalls/batch/settle.ts` · `notDispatchedResult`): a fixed result in
`history` that carries `LLMMessage.notDispatched` (stripped before the wire), a
`tool_start` / `tool_end` bracket carrying the same marker
(`toolCalls/batch/settlementOperations.ts` · `bracketSettled`, the only bracket that ever does), a place
in `iteration_end`'s count — and nothing else. Those calls never returned, so
they may not route, trigger or renew a map as if they had; they never
dispatched, so a reader asking "did it run?" or "is this a tool's result?"
reads the marker, never the role, the sentence or the bracket's
`durationMs: 0` — its `tool_end` carries no `error`, since the call did not
fail (`security/extractSequence.ts`, `../../checkin.ts` · `buildTrail`,
`toolCalls/evidence/producerCorpus.ts` · `producerCorpusOf`, the empty-lookup producer corpus,
`../window/toolNames.ts` · `toolNameOfMessage`, `callLLM/prepareCall.ts`'s closure check,
`../findings/offer.ts` · `isResultMessage`, `../window/ledgerFactPins.ts` ·
`turnStandingOf`, `trace-toolpack/traceToolpack/toolCallJournal.ts` · `notDispatchedOf`,
and every reader of the stream). A reader that only sees the WIRE has lost
the marker (`../composeRequest.ts` · `stripFrameworkFields`), so it reads the
same messages from the committed history, as the closure check, the findings
piece and the collapse do — from the ONE read of `scope.history` the stage
already made: every tracked read is a narrative step, so a second one moves
the record of runs that never settle anything. `capResults` does not measure the sentence: it is
the library's own, fixed and short, and it never passed through dispatch. The
law, the reader table and the three-call example are in `../../README.md` · "A
batch that pauses settles its un-dispatched siblings" and "One owner of 'never
dispatched' — in history and on the stream".

A new EXECUTE boundary (not a new dispatch path — a new place a handler's
return first lands) must also call `declareCoverage`, for the same reason it
must call `refuseOverCeiling`: a limit that only some doors record is a limit
the record cannot be trusted about.

## The `read_skill` gate: role visibility is a FILTER every composer applies (9.86.0)

**Which skill ids a role may see is resolved ONCE per iteration, by the tools
slot, and published on `scope.hiddenSkillIds`. Every model-facing composer in
this stage filters through it before naming an id — in a sentence or in an
event payload.**

**Why.** It used to be a property of one builder. `Agent.hiddenSkillIdsNow()`
was resolved for the `read_skill` DESCRIPTION and nowhere else, so the
description carefully named nothing a role could not see while the gate, one
stage downstream, composed its refusal from `deps.allowedSkillIds(cursor)` —
the graph's raw hop set — and emitted the same raw set as
`skill.rejected.allowed`. A support role that could not see `beta` was told
"Reachable skills: beta" the moment it asked for anything unreachable. The
omission is free and the naming is what leaks, which is why the filter has to
reach every producer rather than the one that happened to be written first.

**And admission still reads the graph.** The filter governs what the model is
TOLD, never what the gate admits: a narrowing may take a schema off the wire,
never a name out of the dispatch map. So the gate keeps two sets — the raw one
it judges with, the filtered one it speaks with.

```typescript
// toolCalls/routing/readSkillRoute.ts — the read_skill gate
const hidden = new Set(scope.hiddenSkillIds ?? []);
const visible = (ids: readonly string[]) => ids.filter((id) => !hidden.has(id));

const hops = deps.allowedSkillIds(currentSkillId); // the LAW: admission
const admissible = dedupeIds([...hops, ...(deps.openSkillIds ?? [])]);
const allowed = dedupeIds([...visible(hops), ...visible(deps.openSkillIds ?? [])]); // the SENTENCE

result = composeReadSkillRefusal({ requestedId, targetClass, hops: visible(hops), openIds: … });
typedEmit(scope, 'agentfootprint.skill.rejected', { requestedId, allowed, … });
```

`composeReadSkillRefusal` is the ONE composer for every arm — reachability,
posture, tree — because the two it replaced disagreed: one offered
"Reachable skills: beta", the other refused that very pick forty lines below.
Its sentences obey the same tense law as anything that lands in `history`: a
tool result is re-read on every later call of the turn, so every clause is a
past fact about the ONE call it names ("was not granted on that call"), it
names the cursor rather than saying "here", and it never offers a hop the
posture would decline. `unknownToolResult` is the same shape for a name
nothing can dispatch, and it names the DISPATCH roster (not the offer —
a held-out tool still runs when named).

### The filter's other half: a Lens may OMIT, a Lens may never DENY

**When the role filter empties a set, the clause that named it is DROPPED. It is
never replaced by the sentence for a set that was empty all along.**

**Why.** The filter's first draft passed the filtered array and nothing else, so
every composer branched on `length > 0` — and "the graph held nothing" and "the
filter emptied it" produced the same sentence. A cursor whose only declared hop
was hidden answered `read_skill` with _"No skill was reachable from 'alpha' when
that call was made."_ The graph was routing `alpha` the whole time. Omission is
free and is always true; the negative is a denial of what the run is holding, and
a model told the map is a dead end stops asking for the door it may not be shown.
The same shape sat in the `'guard'` arm ("no menu was outstanding", plus
"Declared routes moved the cursor instead") and in the unknown-tool roster.
(9.86.1 then dropped the "Declared routes" tail from every no-menu arm for a
second reason: it was composed for all six `TurnRoute.by` values and true of
none in particular — false for a carried-over cursor, false for a menu the
model's own pick had resolved. The arm now takes `turnStartedBy` and states the
one past fact that value stands for.)

**How.** `SpokenIds` is the fact, and `held` is REQUIRED so the compiler asks
every caller the question the call sites each forgot:

```typescript
// src/lib/spokenIds.ts — one set, both halves
export interface SpokenIds {
  readonly named: readonly string[]; // what this sentence may name
  readonly held: boolean; // did the UNFILTERED set hold anything?
}

const hidden = new Set(scope.hiddenSkillIds ?? []);
const hops = spoken(deps.allowedSkillIds(cursor), (id) => !hidden.has(id));
// hops = { named: [], held: true }  ⇒ the hop clause is omitted, not negated.
```

**It is a leaf, and that is the point.** It began life in `toolCalls.ts`, which
put it on the wrong side of the skill-graph fence: the `read_skill` DESCRIPTION
is composed in `src/injection-engine/`, which may not import this stage, so
the one surface the model reads to CHOOSE went on printing "Nothing is reachable
from here" over a graph whose only hop the role filter had removed — the repaired
law, and the surface it mattered most on left out of it. `src/lib/spokenIds.ts`
imports nothing and is reachable from both.

**Tool NAMES are governed by the same fact.** A role that may not see a skill may
not be told the names of the tools that skill brought, so `dispatchRoster` filters
the dispatch map through `scope.hiddenSkillIds` before `unknownToolResult` names
it — using `ToolRegistryArtifacts.toolDeclaringSkills`, the build-time owner of
"which skills declare this tool name". A tool two skills share survives one of
them being hidden (the sole-owner rule the step hold-out already uses), and
dispatch is untouched: `lookupTool` still resolves every name in the map.

And the sentence reports RESOLUTION, not dispatch — `Tool names that resolved to
an implementation on that call: …`. The permission check and the middleware chain
sit between a name resolving and a tool running, and neither is asked to phrase an
error.

Under `reactMode: 'dynamic-grouped'` the tools slot runs inside `sf-llm-call`
and this stage runs outside it, so the boundary's outputMapper bubbles
`hiddenSkillIds`, `dynamicToolSchemas` and `activeInjections` out. A chart
shape is a rendering choice and must not change what the model is told —
`test/skillGraphSelfCallGrouped.test.ts` pins the two shapes to the same
answer.

### A reliability fail-fast ends the RUN, whatever the chart shape

**`reliabilityExecution.ts · failFast` writes the record and breaks; the run
boundary (`Agent · finalizeResult`) raises `ReliabilityFailFastError` from that
record on the OUTER scope.** The record's keys, the read and the error live in
one place, `reliability/failFastRecord.ts` (`RELIABILITY_FAIL_KEYS`,
`failFastRecordOf`, `failFastErrorOf`). It is one of the agent's terminal
verdicts (`core/terminalVerdict.ts`): `Agent · finalizeResult` raises them,
and `Agent · outcomeOf` reads them off the state a mounted chart ended with for
a composition it runs inside (`core-flow/README.md`, Decision 11). Under
`'dynamic-grouped'` `callLLM` runs inside `sf-llm-call`, so the mount carries
both out: `propagateBreak: true` ends the run, and the outputMapper spreads
`failFastRecordOf(s)` (nothing unless a fail-fast fired). Without them the break
stopped only the turn, the outer loop went on to `Final`, and the run returned
`''`.

```ts
const agent = Agent.create({ provider, model, reactMode: 'dynamic-grouped' })
  .reliability({ postDecide: [{ when: () => true, then: 'fail-fast', kind: 'stop' }] })
  .build();
await agent.run('hi'); // rejects: ReliabilityFailFastError, kind 'stop' — as in 'classic'/'dynamic'
```

`test/core/reliability-fail-fast-modes.test.ts` pins one outcome per exit (no
rule, fail-fast rule, mid-stream, pre-check; with and without an output policy)
across all three modes.

**An abort is never a fail-fast.** Once the run's signal has fired, the loop
leaves at its next step: an error the cancelled call threw is rethrown as it
came — never classified, never handed to a rule (a retry rule used to re-ask a
cancelled run up to the loop's cap), never counted against a breaker — and a call
that returned anyway is not judged or retried. No `reliability.*` event, no
record. The loop reads the signal from `$getEnv()`, so EVERY runner's `run` /
`resume` hands a signal passed as `{ signal }` to the stages too
(`core/runEntry.ts` · `nativeEntryFor`) — a composition included: an
agent inside one used to retry a cancelled call up to its cap. Recorded: a
stage that calls `$getEnv()` on such a run is marked
`untrackedSources: ['env']`, and tools see the signal as `ctx.signal`. Pinned
per mode by the same file (stream and complete, with and without a retry rule)
and, inside Sequence / Parallel / Loop, by
`test/core-flow/composed-terminal-verdicts.test.ts`.

### A refusal ends the chart with no answer

**A run that ends on a verdict ends with NO answer, so whoever mounts the chart
reads the verdict off its state; a run that ends on an answer leaves it as the
chart's result** — and only the agent tells the two apart (`Agent · outcomeOf`:
a string, or the validated answer's `{ finalContent, answerValidationCommitted }`
— `breakFinal.ts` · `isValidatedDelivery` — is the answer; a verdict comes only
from state). Two refusals used to end on a value:

- **Answer validation** broke in the Route decider, and a decider that breaks
  ends the chart with the branch name (`'final'`) as its result. Now the decider
  routes on and the final branch's guard (`withheldByValidation`) stops before the
  capture. The answer layer's AssessAnswer, which runs first, skips an answer the
  report withholds — decided from the `answerValidation` report its fold already
  reads (`validatedAnswerMayDeliver`, the guard's own predicate; no extra read).
  The Final mount writes `finalContent` back only from a delivered answer
  (`finalBranchOutput`), so a refusal leaves it as it was.
- **Evidence rails** (without answer validation, whose guard covers rails) ended
  the chart on the refused text. Now `withRailsRefusal` captures it for the record
  — `turn_end` carries it flagged `refused: { by: 'evidence-rails' }`, because the
  answer account explains the refusal from it, and no token is released — then
  ends the branch: no memory write, no `BreakFinal`, no result.

What the record shows differently, and nothing else (measured against the
previous release over every standalone scenario in all three modes):

| run                                                                        | change                                                                                                                                                |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| answer validation refused (or a validated answer the output policy denied) | the Final branch is entered and withheld: its frames, the `'final'` decision, and Route's own narrative lines, which the decider's break used to drop |
| evidence rails, every turn                                                 | PrepareFinal reads `unsupportedValues` once (`Read unsupportedValues = …`)                                                                            |
| evidence rails, refused                                                    | `turn_end.refused`; the branch ends after the capture (no memory write, no BreakFinal frame)                                                          |
| evidence rails, refused, under an output policy                            | no `stream.token`: the one token an output policy releases after acceptance is not released for a refused answer                                      |
| any run given `{ signal }`                                                 | `$getEnv()` callers are marked `untrackedSources: ['env']`                                                                                            |

Pinned by `test/core/refused-answer-ending.test.ts` and
`test/core-flow/composed-terminal-verdicts.test.ts`.

### A self-call skips the policy only while the cursor is MOUNTED

**`read_skill` naming the cursor's own skill is answered before the `skill_read`
permission check — but only when that cursor is mounted. At a PARKED cursor the
same id is a re-engagement, so the policy keeps the question.**

**Why.** The skip rests on one claim: a stay activates nothing, moves nothing,
and reveals nothing the request did not already carry, so there is no capability
for a checker to grant. That is true of a mounted cursor, whose body is in that
call's system prompt and whose tools are on that call's wire. Parking makes it
false: it suppresses the map's contribution and leaves the cursor exactly where
it was, which is why the gate below reads the same id as a RE-ENGAGEMENT and puts
the body and its tools back on the wire next pass. Skipping the check there let a
role whose policy hides the skill un-park and re-activate it — strictly more than
9.85.0 allowed, and a narrowing is only ever allowed to run the other way.

**How.** One predicate, `atMountedCursor`, asked by both gates over the parked
set `parkedNow` computes from `parkedMemberIds` (the maps kernel's own owner of
the fact — the engine imports it, never the reverse):

```typescript
// toolCalls/helpers/mountedCursor.ts — the skill_read permission gate
const stay = atMountedCursor({
  ...(typeof scope.currentSkillId === 'string' && { cursor: scope.currentSkillId }),
  target: requestedSkillId,
  parked: parkedNow(scope), // undefined for any agent that never called .maps()
});
if (!stay) {
  await askCapability('skill_read', skillTarget(requestedSkillId), …);
}
```

`classifySkillTarget` alone cannot answer this: it owns POSITION (is the target
where the cursor stands?), and a park is a fact about ENGAGEMENT. The dispatch
gate writes the same rule as two ordered arms — re-engagement first, then the
self-call notice — and this gate, which has no arms to order, asks the predicate.

## Anything a stage appends as a `role: 'user'` turn (9.86.0)

Two stages here write a message in a person's voice: `wrapUp.ts` (the
out-of-budget instruction) and `stepNudge.ts` (the unfinished-steps teaching
re-ask). Both obey one law, and any new stage that appends a user turn obeys it
too:

1. **It opens with a prefix registered in `src/lib/saidByPerson.ts`.** The
   writer imports the constant the recogniser matches on — never retypes it.
   Without the opening, `isSaidByPerson` credits the framework's own words to a
   person: the window's refusal engine can pin "the current request" on our
   instruction and let the real request be dropped underneath it, and a routing
   rule reading `InjectionContext.history` matches on our bookkeeping (the
   wrap-up used to say "Do not request tools"; the nudge names a skill id and
   every unrun step's tool name).
2. **Every clause is a past fact about the call it was written for.** The
   message stays in `history` and is re-read on every later call of the turn —
   including a schema retry or an evidence recheck — so a present-tense claim
   or a standing instruction is a prediction about a call that has not
   happened.

```typescript
// wrapUp.ts
import { WRAP_UP_FRAME_PREFIX } from '../../../lib/saidByPerson.js';

export const WRAP_UP_INSTRUCTION =
  `${WRAP_UP_FRAME_PREFIX} — the action budget was exhausted before this call, so no tools ` +
  'were offered on it. This call was for the final answer, from what the messages above ' +
  'already hold: what was completed, what remained undone, and anything the person should ' +
  'know.]';
```

The tools are still withheld by `scope.wrapUpAsked` at request assembly in
`callLLM` — a mechanism, never a sentence asking the model to abstain. One rule
decides it, beside the evidence revision's own (`toolsOffAfterRevision`):
`composeRequest.ts` · `toolsWithheld`, asked by `callLLM` and `servedView`.

`test/injection-engine/userTurnProducers.test.ts` walks `src/` for every
`role: 'user'` construction site and fails on one that is neither a registered
frame, nor a person's own words, nor request-only (`callLLM`'s staged-refs
nudge and `reliabilityExecution`'s ephemeral feedback line are the two
request-only producers here — they never touch `history`, which is why they
need no frame).

## Every model-facing sentence this stage composes is REGISTERED (9.86.0)

**A composer here is registered as a row in `test/modelFacingSurfaces.test.ts`,
the row calls the shipped code, and the checker
(`test/helpers/modelFacingClaims.ts`) reads its real output at
`TOOL_RESULT` — the persistent lifetime, because everything this stage
composes lands on a `role: "tool"` message and is re-read for the rest of the
turn.**

**Why registration is not optional.** The checker existed before this release
and it caught nothing new, because coverage was decided by which suite happened
to import it: the `read_skill` refusals and the unknown-tool result were live
producers matching its own rules, and neither had a row. A registered producer
cannot be an unchecked one — the row IS the check — and
`test/modelFacingScan.test.ts` now walks `src/` so an unregistered one fails
with its file and line instead of shipping.

```typescript
// test/modelFacingSurfaces.test.ts — one row per producer, composing the REAL code
{
  id: 'skill-graph — the read_skill REFUSAL composer',
  module: 'src/core/agent/stages/toolCalls/helpers/readSkillRefusal.ts',
  surface: TOOL_RESULT,
  lifetimeBecause:
    'the gate returns it as the result of the `read_skill` call it declined, so it is ' +
    'written onto a `role: "tool"` message and re-read on every later call of the turn',
  reaches: [/was not reachable from 'billing'/, /'rails' posture reserves routing/],
  compose: async () => [
    composeReadSkillRefusal({ requestedId: 'vault', targetClass: 'unreachable', cursorId: 'billing', hops: ['refunds'], openIds: ['debug'] }),
    // … one call per ARM: tree, rails, guard-with-menu, guard-without-menu
  ],
}
```

Two things a new row must carry, because both were assertions with no argument
before: `lifetimeBecause` (a lifetime is what the rules judge on) and, on the
checker side, `exemptBecause` beside any `provableWhen` — the two are now one
discriminated union, so a rule cannot exempt a lifetime without saying why.

What every registered composer here must SAY is stated once, for the whole
agent folder: `../README.md` · "Every library-composed correction is
past-anchored and names no destination" (9.113.0) — past tense about one named,
finished event, and no tool, skill or call named as where to go next. The
batch settlement's `notDispatchedResult` is its example.

Paused tool ownership uses one finite carrier in `servedParties.ts`.
`batchParties.ts` binds original calls to that owner, turn and iteration;
`argumentParties.ts` admits it before a tool pause resumes. The paused call
has priority within the saved budget, and truncation never grants a dropped
name uniqueness-based authority. Tagged labels keep this proof finite without
renaming public tools or authenticating their declared providers.
