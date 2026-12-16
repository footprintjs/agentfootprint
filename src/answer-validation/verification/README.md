**Fold** — verification of structured answer fields.

Use `.answerVerification(setup)` on the agent builder. See the [working example](../../../examples/features/139-answer-verification.ts).

A trusted host declares obligations before the model answers. Each names a field, kind,
scope and source contract. The router matches the exact task and those selectors to one
versioned algorithm. A candidate cannot remove an obligation or pick a fallback. This
module keeps plan construction private. The builder binds a plan to its own runtime.

- [Plan](plan.ts) snapshots the table, rejects ambiguity and pins each selected
  version. The host must change its revision when the authority, data snapshot or
  the meaning of a callback changes. A checkpoint carries a digest rather than code.
- [Execution](run.ts) gives each algorithm one field and a detached evidence parcel.
  Each route has a cooperative deadline. An asynchronous timeout stops admission.
  Host code that blocks the event loop cannot be preempted.
- [Composition](index.ts) supplies one native answer validator. Default enrollment
  observes only. Supplying a base validator explicitly composes its policy, including
  enforcement. A routed pass cannot fill in a missing host comparison. A plan
  marked `closed` owes a verdict on every top-level field of the answer: one
  that no obligation names and no base check compared adds an `undeclared-field`
  gap, without naming the field. Only a check on the whole field counts (its path
  is exactly `/<field>`), and an answer that is not a plain object has the gap.
- [Recovery](../../core/agent/verificationPlan.ts) requires the same plan for pause
  and error recovery. A new user turn can select again. Reopening a saved assessment
  reads the recorded outcomes without re-running the algorithms.

## Host boundaries

Build a plan for the current authorized task. Keep callbacks bound to its exact grant
generation, run and revision. The host owns selection of the authoritative occurrence
and independently admits both positive and contradictory decisions. Its grant reader
must be synchronous, side-effect free, and decline stale or ambiguous observations.
An occurrence ID alone cannot prove a match across runs. A checkpoint digest checks
plan compatibility, never ownership of a record. Retain trusted checkpoints server-side.

Up to 32 obligations and 128 routes are allowed. Every selected route has a deadline
below the validator deadline. Witness data is bounded to 128 KiB per slot. Each required
comparison emits a distinct row. Only a declared reason code can leave the comparison.
Failure to establish scope, resolve evidence or retain permission leaves a claim
unverified. No typed comparison here judges free prose or attests downstream delivery.

See the [builder tests](../../../test/answer-validation/verification/builder.test.ts) and
[recovery tests](../../core/agent/verificationPlan.test.ts).

## Loading an optional algorithm

[Lazy verifier](lazy.ts) accepts the key and ordered reason codes up front. Its `load`
callback returns a verifier, for example from a dynamic import. Only an admitted
comparison needs the implementation. The loader receives no claim or evidence.
An aborted waiter cannot cancel another authorized comparison. A failed or abandoned
load can be retried and a changed manifest cannot supply a decision.

The [STAND chart](../../core/agent/assessment/stand/README.md) reads the committed
validation result. Reopening it never triggers the loader.

## Inspecting an enrolled decision

With the answer layer enabled, [Final](../../core/agent/honesty/verifierStages.ts)
records one native function stage per obligation, in plan order, before
`AssessAnswer`. The comparisons run once in parallel during validation. The stage
locates the **admitted** result after the other checks finish and permissions
are rechecked. Its duration measures that lookup only.

In the exact Final invocation, `stand-verifier-1` writes
`standVerifierDecision` with a format version, one-based slot and zero-based
check index. The index can differ from the slot because host checks come first.
A null index means no matching row survived. An unreachable row is a recorded
decision with its own reason. Read a pointer only with its original turn and
visible validation report. If either is missing or redacted, leave it unresolved.

The branch returns the usual delivery result. No verifier, original witness or
second copy of the result travels through these pointers. Plain validators and
agents with no enrolled obligations retain the original graph.

## Compare fields in one tool result

[Field selection](fields/index.ts) compiles an explicit list into existing STAND
obligations and routes. One text, count or measurement route can serve several
fields. [Source resolution](fields/source.ts) selects a unique successful call by
name and unique ID, or the exact parent occurrence of a tool-free child.
It binds that source to the checkpoint through the two bounded selectors.
A WeakMap keyed by the validation's own frozen call view shares one read across
siblings. The next validation receives a different view even with the same IDs.

The host owns the reader, subject, data freshness, permissions and units. A tool
name and call ID cannot establish authority across runs. Supply a new revision
when any of these change. Explicitly project the schema to the required fields.
Only those fields have saved decisions. See the [tool example](../../../examples/features/140-tool-field-verification.ts).
