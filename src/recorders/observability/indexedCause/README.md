**Trace** — bind native evidence to the exact saved recording.

# Recorded cause handoff

The agent finalizer enrolls only a completed recording with no dropped events.
An ordinary recorder, a JSON copy and a tool cannot enroll a run.

- `capture.ts` keeps the root's native write paths and read prefixes. It excludes
  operands, child logs, model messages and values. A marker, a resume, an
  unsupported inventory or a missing prefix declines this optional projection.
- `eligibility.ts` also protects the partial read of an oversized live snapshot.
  Serialized redaction markers and unsupported source inventories disable both
  partial paths, even if their contents could not be read.
- `filing.ts` compares the independent native and serialized inputs at split,
  then pins the root ticket against the index bytes. Its handle is valid once
  inside the awaited host hook. A failed filing issues nothing. A hook failure
  cannot roll back the recording.
- `ticket.ts` binds the recording's exact scope, ticket, origin and engine leg
  to the revision handed to Foottrace. A receipt alone grants no access.

The producer and reader live in [the trace toolpack](../../../trace-toolpack/indexedCause/index.ts).
