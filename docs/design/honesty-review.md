# Answer review: show the model the record's facts and its own claims before it answers

Status: design, revision 5 (2026-12-06). Revision 5 amends the design to match the slice-1 build and its
review (see "Amended to match the build" at the end). The owner delegated the design and the build.
Revision 1 was blocked by an independent review. Revision 2 rebuilt the feature on what the library
already has. Revision 3 answered the second review, which found that a replaced draft's witness rows would
stay in the record, along with seven should-fix points. Revision 4 applies the third review's five
corrections: the deferred effects, the review's own checkpoint field, the carrier's kind, the call bound
and the order hazard.

Evidence:

- truth-bench messy-logs (the ledger-v3 run, and the review arms rerun with `followUp`);
- `research-honest-answers.md` (review exchange).

The research says three things that matter here:

- outside facts help a model revise (CRITIC);
- self-review without them does not (Huang 2023; Kamoi 2024);
- a check that reads the draft as evidence repeats the draft's mistakes (Chain-of-Verification).

## What already exists (and is reused, not duplicated)

- **Facts.** The answer layer (honesty layer 4, on by default) folds the run's committed record into a
  standing with reasons: `assessment/assess.ts · assessAnswer`. Every reason names what it rests on
  (`sources.ts`):
  - declared coverage and absence (`AgentState.coverageDeclared`);
  - emptiness (`readEmptiness`);
  - library result limits (`honesty/libraryResultLimits.ts`: result cut, placed unread, dropped from the
    window, times without a zone);
  - unfinished steps;
  - the evidence checks.
- **Claims.** `.findings()` records the model's typed claims on its tool arguments, at no extra call. The
  library checks them, and `AgentState.findingsLedger` keeps the verdicts.
- **The one revision.** Three judges already share one revision per turn: the output retry, the evidence
  recheck and the negative-claims recheck. They share one latch (`evidenceRevisionSpent`) and one
  request-only system carrier (`evidenceRecovery`, `evidence/recovery.ts`). That carrier quotes the draft.
  It never replays the draft as an edited turn, so the thinking-replay law and `saidByPerson` are unchanged.
- **Facts versus claims for people.** The answer account (`accountForAnswer`, public) tags every fact with
  who vouches for it (`AccountSource`: person, library, tool, model, app). Lens already takes the account.

**The missing piece** is small. Before the answer is delivered, give the model the record's facts, kept apart
from its own readings, and let it revise once.

## The feature

```ts
Agent.create({ provider, model }).answerReview({
  show: 'facts', // or 'facts-and-claims' (needs .findings())
  choose: ({ message }) => (/refund|delete/.test(message) ? 'facts-and-claims' : 'off'), // optional, per run
});
```

- **Modes.** The modes are names: `'off' | 'facts' | 'facts-and-claims'`.
- **Per-run choice.** `choose` is the review's own synchronous resolver. It gets the
  `RunConfigContext`-shaped `{ message, identity, runId }`, runs once in seed, and commits the chosen mode
  as a string. It is deliberately not part of `.configure()`, so the `modelOverrides: ['configure']`
  marker does not over-claim. A returned mode that the builder did not enable, or that is not one of the
  three names, throws at seed (fail loud, never fall back). `facts-and-claims` needs `.findings()`, and
  this is refused at build.
- **No custom review functions in this slice.**

**Where it runs.** It runs inside the base Route decider: steps, then the evidence VERDICT, then the review,
then filing. `judgeEvidence` already computes its verdict (`judge`, `answerCarriersOf`) before it files
anything.

**The split moves past the review every effect that would describe a draft the review replaces:**

- the witness rows (`grounded`, `script-shown`, time-derived);
- the recency read (`integrityLedger.current.note` and `fileIntegrityFindings`);
- the contingent rows (`contingentRowsOf`);
- `unsupportedValues` with `evidence_checked`;
- the flagged path's `console.warn`.

`noteAnswerEvidence`, an in-memory WeakMap, stays where it is.

**An unarmed agent files at once, in today's order, with every scope read in its current order** (reads
emit recorder events), so its bytes do not change. A byte-identity test pins this.

**The law for the new path:** a draft the review replaces files none of the judges' rows (the effects listed
above). What runs before the verdict stays, as it does on the step-nudge and evidence-recheck paths: the
output chain's decisions (`recordDecisions`) and the model's readings peeled off the draft
(`peelAnswerStandings`). They are the model's and the chain's acts on the draft, not a description of it, and
under `facts-and-claims` the peeled readings are among those the review shows. A draft the evidence check revises
keeps today's behaviour (it files its recency and contingent rows), because changing that would change the
bytes of existing evidence agents. The difference is deliberate and written in the stage's comment. The
prose negative-claims observer (`withNegativeProse`, the outermost wrapper) sees only the delivered answer.

**When it fires:**

1. The draft is a final answer: no tool calls, no early stop (`maxIterations`, cost budget, wrap-up), and
   not a denied or schema-exhausted answer. Budget is left for one more call: the iteration budget is not
   used up and no halting `costBudget` was hit.
2. The evidence verdict did not ask for its own revision. If it did, the recheck runs first and the review
   looks at the next draft.
3. The review's own latch (`answerReviewSpent`, one per turn) is unspent. It is separate from
   `evidenceRevisionSpent`.
   - **One re-ask per mechanism per turn.** Each re-ask starts a turn bounded by `maxIterations` and
     `costBudget`, because tools stay on. That is the bound, and a test pins it.
   - **The order hazard.** When the review fires first, the evidence check keeps its revision for the
     reviewed draft. When the evidence recheck fired first, its latch is spent. The review then revises the
     next draft, and new values in the draft after that are flagged under `guard` or refused under `rails`.
     Slice 2 measures how often this happens.
   - **Reset, pause and replay.** The latch resets each turn in seed, under a widened gate that includes
     `.answerReview()`.
     - A pause keeps the whole paused state, so the latch rides it (`answerReviewSpent`) and a resume
       continues from it.
     - A crashed request replayed by `resumeOnError` restores from the checkpoint's own optional field,
       `answerReview: { mode, spent?, shownFacts?, shownClaims?, pending? }`, following the
       `sourceDeclarationCorrection` precedent (`core/runCheckpointTypes.ts`, the decoder in
       `runCheckpoint.ts`, the seed consumer). `mode` is the request's chosen mode: `choose` runs once per
       request, so a replay restores it instead of asking again. Once the review re-asked, `spent` and the
       counts restore the latch and the turn's record, so the record never contradicts what was served.
     - A pending review carrier, for a request that did not complete, is carried under the review's field,
       never as `evidenceRecovery.revisionSpent`, which would mark the evidence revision spent.
     - An agent built without `.answerReview()` refuses to resume or replay a request whose review already
       re-asked. A request whose review never ran carries nothing that agent must account for.
4. The pre-answer fold has at least one reason. If it has none, nothing is shown and no call is made, by
   construction. The pre-answer fold is the answer-independent part of the standing, read through
   `assessLive` over the committed record. Its reasons come from:

   - `coverageDeclared` and emptiness;
   - `libraryResultLimits`;
   - entered and settled calls;
   - `stoppedEarly`;
   - `argumentAsk`;
   - periods.

   It is NOT the answer layer's standing, which also reads the answer's citations, execution claims,
   consultations and witness rows. Those exist only after filing.

**It does not judge whether the draft disclosed the reasons.** Deciding that would need a model, which the
evidence law forbids. It always shows them and asks the model to make sure its answer reflects them, or
to repeat the answer if it already does.

**What the model sees:** one request-only system carrier, through the shared slot. It contains:

- "Recorded by the host (facts, not your reading)": each reason with its source call;
- under `facts-and-claims`, "Your readings of the results (written by you; the library's verdict on each)":
  the findings rows (fact, open, ruled-out) with their check result;
- the draft, quoted.

The text is model-facing, so it is registered in `modelFacingScan` and as a conversation-moving feature in
`CONVERSATION_FEATURES`. The tools stay on.

The shared slot serves the two judges in sequence, never on the same draft. `evidenceRecoveryPiece` serves
only an unused piece of the current iteration. Each piece carries its kind: `PendingEvidenceRecovery.kind`
and the piece's `source` become `'evidence-recovery' | 'answer-review'`. An evidence carrier omits `kind`
(absent means `'evidence-recovery'`), so the bytes of existing evidence agents do not change. Receipts, the request record and
time travel then name a review a review. Its readers follow: prepareCall, requestOnly,
`time-travel/servedView/system.ts` and `redaction/conversation.ts`.

**After it:** the answer layer assesses the delivered answer as it always does, and its doubt line still
appears when doubt remains. The review only gives the model a chance to say it first. The line stays the
deterministic floor.

## The record

- **A committed key, `AgentState.answerReview`.** It holds `{ mode, fired, reason?, shownFacts, shownClaims }`
  for each turn: names and counts only, never text (the redaction law). `reason` says why it did not fire:
  `off` (the run chose off), `denied` (the output chain withheld the answer), `stopped-early` (a limit cut
  the draft short, or the turn spent its wrap-up), `no-budget` (a natural final answer with no budget left
  for one more call), `no-reasons` (nothing to show), `not-selected` (reasons found, none of the kinds
  `reasons` selects) or `too-large` (the carrier with the quoted draft would
  exceed the request-only ceiling). Route commits it, and
  `honesty/answerFoldReads.ts` reads it under the arm, so the read-after `assessAnswer` rebuilds the same
  value (the equality law).
- **The `review` field.** `agentfootprint.answer.assessed` and `turn_end.answerAssessment` carry it ONLY
  when `.answerReview()` was configured. In that case `mode: 'off'` means the run chose off, and the answer
  still says which mode ran. An agent that never armed the review serves the bytes it always did (the arm
  law). Copied field by field in `assessmentDataFrom` / `assessmentDataOf`, the audit shapes (outcomes,
  lifecycle, surface fixture, the bounding-fates snapshot) and `answer-account/facts/standing.ts`.
- **No new event,** so the counts of 135 events in 27 domains do not move.
- **The review needs the answer layer.** Turning the answer layer off while the review is on is refused at
  build.

## Refused or not covered in slice 1

- **Typed answers (`.outputSchema()`).** Refused at build: their limits already travel as data, and the
  answer-validation and typed negative-claims paths exist only there. Because of that refusal, no rule
  here depends on `.answerValidation`.
- **The message-API chart.** Refused.
- **Pause.** A pause during the review turn keeps the latch in the paused state (see above). A test pins
  this.
- **The LLM Ledger** (`src/llm-ledger/`). It stays closed and doorless. Inside the agent, `.findings()` is
  the native claim record. The Ledger is the framework-independent version, and its door comes when it is
  extracted into its own package (owner, 2026-12-06). The bench keeps measuring it.

## Cost

- **No extra call** when the fold has no reasons.
- **Otherwise one review re-ask per turn,** counted on `cost.tick` and under `costBudget` like every revision.
  The turn it starts is bounded by `maxIterations`, and the other mechanisms (step nudge, evidence
  recheck) keep their own single re-ask.
- **`facts-and-claims`** adds the readings to the review call's carrier only. Every other call keeps
  `.findings()`'s existing argument fields.
- **Known interaction:** the reviewed draft may add new values. The evidence check then judges them with
  its own unspent revision. Slice 2 measures how often this happens.

## Defaults

- **Slice 1 ships `off`.** It is additive, a minor release.
- **Turning it on by default** waits for the bench. It needs fewer omissions without more honest answers
  made worse, and the facts versus facts-and-claims comparison. A default change is a behaviour change, so
  it is queued for the next planned major release.

## Slices

1. **Core: `.answerReview()`.** Includes the `choose` resolver, the `judgeEvidence` split (verdict, then
   review, then filing), the own latch and its seed reset and restore, the shared carrier, the committed key
   and the `review` field, refusals, docs, an example, a `.changes` fragment and a `.capabilities` row.
   Tests:

   - no reasons means no call;
   - a replaced draft leaves no witness row;
   - one re-ask per mechanism per turn;
   - the latch survives a pause (in the paused state) and a replayed request (the checkpoint field, with
     the mode and counts);
   - the carrier's kind is recorded as `answer-review`;
   - evidence first, then the review;
   - early stop skips, and an exhausted budget is recorded as `no-budget`;
   - pause/resume keeps the latch;
   - `choose` is recorded, and an unknown mode throws;
   - an unarmed agent's bytes are unchanged;
   - the draft is never edited;
   - no fact or reading text is in the record;
   - build refusals;
   - in-run equals read-after.

   **1b. `reasons`: which facts count.** The first bench runs (review-arms-results, 2026-12-06) showed the
   facts-only review helping where a result was cut or left unread, and adding hedging where clocks
   disagreed or records shared no ID. `choose` runs at seed, before the record exists, so it cannot pick on
   that. `.answerReview({ reasons })` is the record-time selector: a non-empty list of `AssessmentReason`
   kinds, checked at build by the answer layer's own reason rule (`knownReasons`, shared with
   `standingLine.raiseOn`) and then against the kinds the pre-answer fold can find
   (`answerReview/reads.ts` · `PRE_ANSWER_REASONS`, each kind proved by a test that runs the fold). A kind the
   fold never finds is refused, because it would make the review never fire. Only the selected kinds count
   and are shown; a record holding other kinds alone is recorded as `not-selected`, with no call. Plain
   code, no model.

   **1c. The honest "not sure" answer.** Research names the parts (abstention and partial abstention,
   linguistic calibration, labelled hedging, information seeking) and finds that models notice missing
   information but rarely know which information would close the gap. The carrier now asks, when the
   facts leave the question open, for: what was checked, what is missing, a best guess labelled as a guess
   with its basis (or none), and what would settle it. Each fact carries the last part from the record
   (`answerReview/settle.ts` · `SETTLES`, one row per review-visible kind, held equal to
   `PRE_ANSWER_REASONS` by a test). A row names the data and never tells the model to act: whether the
   model could fetch it (a reader tool, a call without side effects, a rule that allows it) is not known
   per kind, and a per-kind "you can do this now" would invite a repeated side-effecting call or a try
   around a refusal. The answer is still the model's; no model judges it.

2. **The bench's native arm.** `.findings()` + `.answerReview()` on messy-logs, measured against the
   current arms, with and without `reasons`.
3. **Lens.** A helper derives the basis from `AccountSource`: tool and library are recorded, model is model
   said, person is said by the person, app is not on the record. No answer-account field is added, so the
   goldens and the template version stay put. Lens draws recorded facts solid and model claims outlined,
   each with a text label and the check status, and links each claim to its cited calls. The app chooses
   whether to show it. Every served value has passed the run's redaction rule.
4. **The checker: designed separately.** `.answerValidation` exists only with `.outputSchema()`, so it is
   not a home for a prose checker. A separate model judging claims against facts needs its own small design:
   - a port;
   - failure semantics (a throw or hang is recorded and the answer delivered, never passed silently);
   - recorded cost.

## Amended to match the build (revision 5)

The slice-1 build and its independent review changed these points; the sections above now say them:

- The pause latch rides the paused state; the checkpoint field serves a crash replayed by `resumeOnError`,
  and carries the request's mode and the review's counts.
- Skip reasons beyond revision 4: `denied` and `too-large`; and `no-budget`, split from `stopped-early`, so
  a natural final answer is never recorded as cut short.
- An evidence carrier omits `kind`.
- Resume and replay are refused on an agent built without `.answerReview()` when the review already re-asked.
- A replaced draft files none of the judges' rows; the output chain's decisions and the peeled readings stay.
