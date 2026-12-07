---
type: added
---

**`.answerReview({ reasons })` — choose which recorded facts the review steps in for.** Name the
assessment reasons that count (for example `['result-cut', 'placed-unread']`): the review fires only when
the record holds one of them, and shows only those. A record holding other kinds alone is recorded as
`reason: 'not-selected'` and no call is made. Plain code over the record, no model. Leave it out to count
every reason, as before. Refused at build: an empty list, an unknown name, and a reason the review cannot
see because it exists only once the answer does (for example `value-unsupported` or `sources-conflict`). The same checked rule now
validates the answer layer's `standingLine.raiseOn`, with unchanged messages.

The review now words `check-unreachable` for the model as what it means before an answer exists — the
record of tool calls or result limits is incomplete — instead of "the app's answer checks could not reach a
verdict on this answer".
