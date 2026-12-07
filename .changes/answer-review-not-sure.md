---
type: changed
---

**`.answerReview()` asks for the honest "not sure" answer.** When the recorded facts leave the question
open, the review now asks the model for what it checked, what is missing, its best guess labelled as a
guess with what it rests on (or that it has no basis), and what would settle it. Each fact it shows now
carries what would settle it, in the library's words for that kind of reason (for example "the part of
the result that was cut off", "data for the time the question asked about"), marked when the model can
still do it with its tools. Applies only to agents that armed `.answerReview()`; the record is unchanged.
