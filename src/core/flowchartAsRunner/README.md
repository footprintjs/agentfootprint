**Map** — Use a flowchart as a runner

The runner opens one native execution. Its chart gives the supplied flowchart a
message, then returns the selected answer. A parent mounts this same chart through
`getSpec()`, so it sees the same text and the same steps as a standalone call.

The supplied chart should finish with a step that writes its fields and returns
nothing. A footprintjs mount passes an explicit return in place of the state.
After a final fork, add one plain step to finish writing the state.
