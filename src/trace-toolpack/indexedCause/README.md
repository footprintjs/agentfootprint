**Mixed** — file the root index and open it for a bounded dependency walk.
In `index.ts`, `indexRecordedCause` is the Trace writer and
`openIndexedCause` constructs the authorized Lens.

# Indexed explanations

Use the public observation entry point. During the awaited recording callback,
`indexRecordedCause` consumes the [recorded handoff](../../recorders/observability/indexedCause/README.md)
once. Store the receipt privately beside the host's retention policy.

For a later request, get the current ticket under the caller's own scope.
`openIndexedCause` binds that ticket and scope to the saved revision.
The host decides access on each lookup. Opening the reader does not fetch
the recording body. Use `latestWriter` for a field address and pass `cause`
to the [trace tools](../README.md) for the selected dependency walk.

At filing, [inputs.ts](inputs.ts) can locate the last write of a requested
field and its read keys with no earlier exact write in this root. Keep this
producer diagnostic private with the receipt. No value or new grant is issued.

A long backward walk can retain an exact prefix of whole edges within the
response limit. [display.ts](display.ts) marks this incomplete view truncated
and keeps the gap codes. The graph is read once.

A writer identifies a recorded change. A missing page, permission refusal
or incomplete read leaves a gap. None proves what caused the answer.
