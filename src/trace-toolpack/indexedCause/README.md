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

A writer identifies a recorded change. A missing page, permission refusal
or incomplete read leaves a gap. None proves what caused the answer.
