**Map** — Caller-built memory

The definition gives the original read and write charts to the normal Agent mounts.
Its rule name goes in the recorded memory row as `retrieval`. The read mapper checks
`formatted` and records `memoryHandoverCount_<id>` on the parent snapshot. This
counts messages produced by the chart. The delivery stage still decides what the
provider receives. An explicit empty list records zero.

Conversation writers with a store use the usual turn resolver. A successful write
also records one number under a reserved conversation id beginning with
`__agentfootprint_flowchart_turn_v1__:` in the same tenant and principal. Never use
that prefix for application conversations or corpora. The store needs consistent
list, get and conditional write support. Serialize turns for a given conversation.
A conflicting marker fails the run and cannot undo a caller's write.

A reader without a store or writer defaults to external lookup (rag). A store or writer
selects conversation memory. An explicit flavor wins in either case.

Readers see `messages` on each visit. Writers receive the history in `messages`
and the accepted turn in `newMessages`. A new visit receives no previous handover. Private chart
fields stay local to their chart.
