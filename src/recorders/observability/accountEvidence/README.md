**Trace** — facts captured during execution for checking a saved answer.

# Incremental inputs to the answer account

For recordings filed in parts, pass `{ accountEvidence: true }` to `recordRun`
before running the agent. Pass the resulting `toRecording()` object directly to
the parts writer. A copied or parsed recording has no capture. Leaving the
option out keeps the existing producer and wire shape.

The projection supplies inputs to the existing answer account. On every read,
the host applies the current declarations and `showLeaves` policy. The reader
cannot use this projection as a general recording or commit log.

| File | Responsibility |
| --- | --- |
| [Facade](../accountEvidence.ts) | Attach a private capture to the recorder's result and check it against the detached export before filing. |
| [fields.ts](fields.ts) | Select the event, stage and final state fields read by the account, including the complete terminal verdict. |
| [archive.ts](archive.ts) | Read an eligible earlier format-2 base in memory. Match a resumed tool to its held history and exact occurrence before folding. |
| [book.ts](book.ts) | As events arrive, index identical facts once and group adjacent events by stage and session. Each index still denotes one event in its original order. |
| [read.ts](read.ts) | Verify version, bounds, references, owner and completion before restoring the input to the regular fold. |

Only matching event facts are compared at filing. The producer never rebuilds
missing facts from a later history. The state contribution comes from the
exported snapshot, without walking its commit log or subflows. The engine ID
and event owner are checked separately. Neither the internal content digest
nor the event source is a grant. The authorized artifact reader must check the
parent, all dependencies, retention and the binding to the original index.

The index holds **sensitive recording data**, including history and tool
results needed to apply a host's current row declarations. Keep it under the
same access restrictions as the recording. A policy marker, resume, source
omission requiring commit evidence, missing call address, dropped timeline,
unreadable input or exceeded bound disables this shortcut. The ordinary
recording remains available under its existing rules. An invalid saved index
does not authorize reconstructing an answer from partial data. Evidence of
an earlier version is not invalid, only unusable: it predates a state key the
account reads now, so that filing is explained from the whole recording, under
the same byte ceiling.

Bounds are 32,768 events, 2 MiB for serialized evidence and 8 MiB for the
logical expanded input, using conservative per-event charges. Host limits
still apply. If the account starts reading a new field, add it to the
projection and raise `EVIDENCE_VERSION` in the same change: evidence filed
without the field cannot be told apart from evidence that has it. The state-key
guard removes every key the projection leaves out from a real recording and
requires the same account, so a missed key fails by name.

- [Real agent and two declaration sets](../../../../test/answer-account/incremental.test.ts)
- [Bounds and refusal controls](../../../../test/answer-account/incremental-boundaries.test.ts)
- [State-key guard and failed memory searches](../../../../test/answer-account/incremental-state-keys.test.ts)
