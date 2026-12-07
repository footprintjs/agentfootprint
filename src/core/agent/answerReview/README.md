**Mixed** — before an answer is delivered, the record's facts shown to the model, kept apart from its own readings.
Fold: `fold.ts` · `preAnswerReasons` — the answer-independent part of the answer layer's standing, run through the layer's own fold (`../assessment/assess.ts` · `assessLive`); `options.ts` · `answerReviewRecordOf` — the committed record read back.
Lens: `carrier.ts` · `composeAnswerReview` — the one request-only system instruction, served once through the shared slot (`../evidence/recovery.ts` · `evidenceRecoveryPiece`).
Walker: `judge.ts` · `judgeAnswerReview` — the review's step in the Route decider (`../stages/route.ts` · `buildJudgingDecider`); `stage.ts` · `answerReviewStage` — the `answer-review` branch.

# `answerReview/` — `.answerReview()`

Design: `docs/design/honesty-review.md`. Guide: `docs-next/content/docs/build/answer-review.mdx`.

## What it does

When a would-be-final answer rests on a record that holds reasons for doubt —
a lookup that came back empty, a result the library cut, a call that did not
complete, a period a tool's data does not reach — the model is shown those
reasons, each with the calls it rests on, before the answer is delivered. It
may revise once per turn. Under `show: 'facts-and-claims'` it is also shown its
own readings (`.findings()`), each with the library's verdict on it.

## What it does not do

It never judges whether the draft disclosed the reasons. Deciding that would
need a model, which the evidence law forbids. It always shows them and asks the
model to make sure its answer reflects them, or to repeat the answer if it
already does. The answer layer then assesses the delivered answer as it always
does; its standing line stays the deterministic floor.

## The order inside the Route decider

Steps, then the evidence VERDICT, then the review, then filing. Under the
review's arm, the evidence judge holds every effect that describes the draft
(the witness rows, the recency read, the contingent rows, `unsupportedValues`
with its event, the warning). A draft the review replaces files nothing; a
draft that stands files them in the order an unarmed agent does. An unarmed
agent files at once, byte-identical to before.

## Files

| File         | Role                                                                                             |
| ------------ | ------------------------------------------------------------------------------------------------ |
| `types.ts`   | options, the arm, the committed record (`AgentState.answerReview`)                               |
| `options.ts` | build-time checks (incl. the `reasons` selector), the per-run mode (`choose`), the record reader |
| `fold.ts`    | the pre-answer read list and fold                                                                |
| `reads.ts`   | leaf: the pre-answer read keys and the reason kinds the fold can find (`PRE_ANSWER_REASONS`)     |
| `settle.ts`  | what would settle each fact the review shows (`SETTLES`), from the record                        |
| `carrier.ts` | the carrier's text: facts, readings, the quoted draft                                            |
| `judge.ts`   | when it fires, and the record it writes                                                          |
| `stage.ts`   | the `answer-review` branch: latch, iteration bracket, loop                                       |
