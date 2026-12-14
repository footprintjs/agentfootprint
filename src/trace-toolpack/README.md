**Lens** — the served view of a COMPLETED run's record, composed for a model:
bounded by default, honest about what it cannot see, redaction-respecting.

## What it reads / what it writes
- Reads the finished run through footprintjs's own owners — `causalChain`,
  `commitValueAt`, `findLastWriter`, `sliceForKey`, `arrayProvenance`,
  `elementProvenance` — and re-derives none of them. Partial-coverage lines read
  the recorded disposition EVENT (owner: `src/integrity/disposition/ledger.ts`),
  never a live ledger.
- Writes tool results into the model's history. Every value it serves passes
  through `bounded.ts`.

## The one law here
It never re-runs anything and never reconstructs around a redaction. Where the
record is bounded or missing, the answer says so rather than filling the gap —
an attention omission that must stay visible.

## Stage lists in the trace index

The ordinary trace pack indexes linked stages and recorded stage lists in the
same order: stage, each branch, then the next stage. A list is checked before
any of its rows are indexed. Listed stage errors must be bounded recorded JSON
and are copied before display. If the list is malformed or exceeds its budgets,
the trace pack reports that gap and retains independently recorded commit-log
facts. Saved-recording admission and cause graphs use their own proof.

## An id a provider reused: the latest call decides
A provider may reuse a tool-call id across turns (the library's own fallback
ids are minted per provider instance). `inspect_tool_call` answers for the
LATEST call under the id. For recordings with call addresses, the journal
uses the selected call's address to join its proposal, result and events
through the shared recorded-call reader. It reports a missing or unreadable
result explicitly. Older recordings use the order of the recorded events
(`traceToolpack/toolCallOccurrence.ts` · `latestCallOccurrence`) and the
committed history. Duration comes from the selected occurrence's
`tool_end`. The journal reads "not dispatched" when that bracket or the
corresponding history message carries the batch settlement marker
(9.113.0, `notDispatchedOf`). Governance rows, check-ins and validation reports
need evidence that links them to the selected occurrence. The shared reader
(`semantics/toolRan.ts` · `toolRanOf`) reads whether the tool ran from
that bracket. A call that never reached its tool (an unknown name, rejected arguments, a rule that
refused it, a person who declined it) reads `ran with: nothing — call 'u1' was
never executed.`, and its outcome line never says `ok`: with an error,
`outcome: error — call 'u1' was not executed: the tool was never entered`;
without one, the decline or refusal first (`outcome: declined — a person was
asked at the check-in; call 'g1' never reached its tool`, `outcome: refused by
a rule — call 'p1' never reached its tool`), else `outcome: not executed — call
'u1' never reached its tool`. An error on a record written before
`tool_end.entered` existed reads `outcome: error — this record does not say
whether the tool ran`.

```text
c1 answered 'first answer' in 1ms, then — reused — threw 'second call failed' after 27ms:
  result: "second call failed"
  outcome: error — the tool threw or returned a failure
  duration: 27ms
```

## Below the run: one descent, two doors
A record BELOW the run is opened by reference, through ONE implementation
(`innerDescent.ts`: a one-slot memo, the param-shaped ask, the three-line
frame). Two doors use it: `inspect_tool_run` (the record a chart-as-tool kept,
in the store the runner writes, `core/innerRunRecords.ts`) and
`inspect_subflow` (a subflow mount's OWN log, read through footprintjs's
`getSubtreeSnapshot` — `subflowRecords.ts`). The inner
views are this pack's own tools over the inner record, so inner answers carry
the same reason codes, folded from the inner record's own `initialState`.
Inner ids are said to be inner on every answer; an outer tool handed one
corrects toward the mount (`traceToolpack/navigationHints.ts` · `innerIdMessage`), so step-id
schemas carry no `enum` when subflows kept their own logs. A nested mount opens
one level at a time (`subflowRecords.ts` · `mountChain`). The outer views name
the door in ONE line and print nothing from inside — and only when following it
gives a true answer (pinned by a follow-every-hint property in
`test/trace-toolpack/inspectSubflow.test.ts`): a merge-back under a renamed
key names the mount without claiming a writer inside, a `beforeStageId`
question considers only mounts that ran before the anchor, and a pack opened by
`inspect_tool_run` names no `inspect_subflow` door it cannot route to.

```text
> who_wrote({ key: 'toolSchemas' })
no tracked write to 'toolSchemas' in the commit log. …
⚠ never-written
↳ but subflow sf-tools#33 wrote 'toolSchemas' in its OWN log (not merged back here): inspect_subflow({ mount: 'sf-tools#33', key: 'toolSchemas' }) names the writer.
> inspect_subflow({ mount: 'sf-tools#33', key: 'toolSchemas' })
INSIDE SUBFLOW sf-tools#33 — "Tools": its own log, 3 commit(s), the mount's seed first.
'toolSchemas' was last written by sf-tools/compose#35 — "sf-tools/Compose" (verb: set): …
⚠ that step also consumed args. ⚠ incomplete-sources
```

## Files
- `traceToolpack.ts` — the canonical entry for the twelve trace tools; `traceToolpack/` owns their existing factories, views, evidence readers and bounds.
- `innerDescent.ts` — the one descent below the run, shared by both inner doors.
- `subflowRecords.ts` — where a mount's own log is, and why it is not.
- `bounded.ts` — the one bound every served value passes through.
- `selfExplain.ts`, `traceDebugAgent.ts` — the two conversational doors.
- `selfExplainHost.ts` — hands `selfExplain.ts`'s three pieces (binding, skill,
  provider) to the agent builder's port (`core/agent/selfExplainPort.ts` ·
  `registerSelfExplain`) at load, because this folder sits above the agent and
  the builder may not import it. The root door takes `Agent` and
  `AgentBuilder` from this file, so the registration travels with the class
  even through a bundler that skips a barrel; it is listed in package.json
  `sideEffects`. `traceDebugAgent.ts` builds its agent from the same import,
  which is how `/observe` (it exports no class) registers too.
- `../lib/traceToolNames.ts` (a `lib/` leaf, so the agent builder reads it without
  importing this folder) — the two facts `.selfExplain()` needs BEFORE the pack
  loads (the names it reserves, the "no run yet" answer). The pack itself is
  reached through `import()` on the first iteration the skill is active
  (`selfExplain.ts` · `lazilyMountedTraceTools`), so an agent that never
  enables it never ships it; `/observe` and `/debug` carry it eagerly, on
  purpose. Fenced at the bundle graph by
  `test/trace-toolpack/browserGraph.test.ts`.
- `debugPrompt.ts` — the methodology text both doors share, so they cannot drift.
- `openRecording.ts`, `lazyToolpack.ts`, `types.ts`, `index.ts`. The inner-run
  store this pack reads is written by the runner and lives with it, in
  `core/innerRunRecords.ts`; `index.ts` re-exports its names unchanged.

## Saved commit and field index

The [recording finalizer](../recorders/observability/indexedCause/README.md)
hands a scoped, short-lived handle to a trusted host. The host keeps its own
database and receipt. `indexedCause/index.ts` checks the current recording and
supplies a synchronous, per-page grant to Foottrace. `latestWriter` resolves
one top-level key. `traceCauseTools` applies its usual limits to the resulting
backward-only graph. Attention, control, forward reach, children and exact
source versions remain uncollected. Never turn an empty discovery list into a
health verdict. See the [example](../../examples/features/138-indexed-recorded-cause.ts).
