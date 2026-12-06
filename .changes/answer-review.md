---
type: added
---
**`.answerReview()` — show the model the record's facts before its answer is delivered.** When a
would-be-final answer rests on a record with reasons for doubt (a lookup that came back empty without
saying what it searched, a result the library cut, a call that did not complete, a period a tool's data
does not reach), the model is shown those reasons, each with the calls it rests on, in one request-only
system instruction, and may revise once per turn. `show: 'facts-and-claims'` (with `.findings()`) also
shows its own readings, each with the library's verdict. No second model judges the answer, the draft is
never edited, and with no reason nothing is shown and no call is made. An optional synchronous
`choose({ message, identity, runId })` picks the mode once per request. Each turn commits
`AgentState.answerReview` (names and counts only), carried as `review` on `answer.assessed`,
`turn_end.answerAssessment` and `assessAnswer()` — only on an agent built with it. The served piece is
named `answer-review`. The one-per-turn latch survives a pause, and a `resumeOnError` replay restores
the request's mode, the latch and the counts from the checkpoint's new optional `answerReview` field.
Refused with `.answerLayer(false)`, `.outputSchema()`, facts-and-claims without `.findings()`, and the
message-API chart. Off unless configured; an agent without it is unchanged.
