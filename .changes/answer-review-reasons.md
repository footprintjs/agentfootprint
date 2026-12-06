---
type: added
---

**`.answerReview({ reasons })` — choose which recorded facts the review steps in for.** Name the
assessment reasons that count (for example `['result-cut', 'placed-unread']`): the review fires only when
the record holds one of them, and shows only those. A record holding other kinds alone is recorded as
`reason: 'not-selected'` and no call is made. Plain code over the record, no model. Leave it out to count
every reason, as before; an empty list or an unknown reason is refused at build. The same checked rule now
validates the answer layer's `standingLine.raiseOn`, with unchanged messages.
