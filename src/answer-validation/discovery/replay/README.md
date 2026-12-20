**Mixed** — preserve the links behind a delivered finding.
The Trace in `capture.ts` retains the executed path. The Lens in `read.ts` projects one authorized step of the saved evidence.

# Explain one saved finding

`captureFindingProof` projects the finding flow while its executor still owns the
original commit log, read tree and control recorder. It starts at the final
`answer` writer and walks Foottrace's data and control edges. A direct run has
11 steps. The single authorized return to the gate adds seven. The record
retains only the executed path and selected facts, bounded to 64 KiB.

New records carry each stage's native zero-based `commitIdx`. Pair it with the
finding run ID before moving a shared cursor. Earlier records retain navigable
links but no index. Never infer one from traversal order or another run.

Each read writes its own occurrence and a cumulative list. The projection joins
by occurrence, verifies the selected scope and compares each previously seen
observation. Array order has no meaning. The reader suppresses quantities for
failed, stale, contradictory, malformed or unidentified observations.

For a stopped read, `didRead: false` means no receipt was accepted. New
proofs record `receiptAccepted: false` and whether this particular attempt
entered the host dispatcher. With `dispatchAttempted: true`, downstream
`execution` remains `unknown` even if the host threw immediately. Otherwise
it is `not-dispatched`. Earlier proofs with only `didRead` and `stop` cannot
establish whether dispatch was attempted. Neither a stop nor a missing
receipt proves a source was empty.

## Storage and authorization

Keep the original `pin` in trusted storage bound to the caller, turn and delivered
field. Store the exact `record` string privately. A hash detects a changed record
only when the pin is independently trusted. Rebuilding the pin from the retrieved
bytes would discard that safeguard. Neither value belongs in model context.

`readFindingProof` and the `explain_finding` tool use the same host port. On every
call the host authorizes the result, every requested scope and every observed
occurrence synchronously before storage and again before disclosure. Return
true only for the caller's current grant to the entire projection, including
fact and finder IDs, version, revision, scope labels, counts and reasons. The
store can be asynchronous. Use a bounded read and enforce tenant ownership in
the store. Rebind the tool for each result and caller.

Start at `answer` and follow a returned parent ID. The agent receives stage IDs,
projected facts and immediate links. Private occurrence IDs, raw observations,
filters, user text, provider payloads and host exceptions stay outside the tool.
No business tool, model or recovery action runs during replay. The general
cause tools serve broader recording graphs. This tool can navigate only the
single finding that the host bound.

A missing proof means there is a gap. An unavailable response means no step
can be disclosed. Neither permits an absence claim. A recorded positive or
negative refers only to the authorized scope at the time of the original run.
A new search requires another authorized run.

## Change checks

When changing a flow stage, exercise the direct, skipped and repeated routes
in `test/answer-validation/discovery/replay/`. Check both the graph emitted by
the executor and the model-visible response. The scripted agent there follows
only the step IDs it actually received. It measures tool behavior, without
testing a live model's interpretation.

## Recovery choices

A decision at the first recovery stage records the built-in action,
selection mode, outcome and proposed action. A selected plugin also has an
ID and version. Use stable public labels. The proof omits callback code,
exceptions and the full receipt. The next gate may still decline the read.
Follow the dispatch and observation steps to see what happened. Reopening a
proof invokes no strategy or business operation. Earlier records with just
`retry` and `recovery` have no attributed strategy.

Upgrade proof readers before enabling the new writer in a mixed deployment.
An older reader that accepts exactly two recovery fields will decline an
enriched step, including an explicitly recorded built-in choice. Preserve
the original pinned bytes. Never strip fields to make an old reader accept them.
