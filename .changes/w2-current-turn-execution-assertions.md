---
type: changed
---

**Recorded execution findings can include answer offsets.** For a completed turn hosted by `standingAgent` with `onCompletedTurn` enabled, a recorded execution finding matched to text in the delivered answer can include an optional `span` through `Agent.getLastSnapshot()` and `openSavedRecording().readRoot()`. Its `start` and exclusive `end` are zero-based UTF-16 code-unit offsets into the delivered answer.
