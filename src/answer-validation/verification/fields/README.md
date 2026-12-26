**Fold** — STAND compares declared answer fields with an authorized reading or the tool message delivered to the provider.

[The plan](index.ts) chooses an exact comparison for each declared top-level
field before generation. Missing fields stay required. An extra answer field
that neither the plan nor a base policy checked leaves the answer unverified.
Use non-sensitive keys. Each key and decision is visible in the report.

For an enforced pass, [inspect the fields that earned Known](../../scope/README.md) on the live or replayed assessment.

## Choose the evidence

Read `agent.answerValidation()?.toolFieldSource` alongside `status` and
`checks`. This label identifies the **requested source**. A missing or
unreachable check supplies no proof. Older recordings lack the label.

| Label | What a field pass means |
| --- | --- |
| `host-read` (default tool mode) | The answer matched the [host's reading](source.ts) for one successful named call. The host vouches for its contents. |
| `parent-read` | A tool-free child compared the answer to a parent reading. The host vouches for the occurrence and its contents. |
| `served` | The answer matched a field from the actual tool message submitted to the answering provider. A host-supplied value cannot fill a gap. |

## Verify a trusted target

Use a confirmed selection or another trusted request identifier. Ask for
clarification when its meaning is ambiguous. Build a fresh plan for the run.
Here `selectedCity` comes from that selection, and the host's `grant` belongs
to this run, principal, call and data revision.

```ts
const plan = toolFieldVerification({
  task: 'weather',
  revision: grant.revision,
  source: { mode: 'tool', name: 'weather' },
  projection: 'served',
  fields: [
    { key: 'city', kind: 'text' },
    { key: 'tempF', kind: 'measurement' },
  ],
  target: { field: 'city', argument: 'location', value: selectedCity },
  allowed: (id) => grant.current() && (id === undefined || id === grant.toolCallId),
  read: (occurrence) =>
    grant.current() && occurrence === grant.toolCallId
      ? { occurrence, revision: grant.revision, values: {} }
      : undefined,
});
```

Use `.answerVerification(plan)` to **observe**. This still delivers the
answer. To **withhold** a failed or unverified answer use
`.answerVerification({ ...plan, base: enforcingPolicy })` with a real
`AnswerValidationOptions` policy in `enforce` mode. Its own comparisons
must also pass. Keep the generated plan intact when adding the policy.
This is an answer check after execution. Use a pre-execution control to
prevent a tool from acting on an unauthorized request.

The optional target adds three separate rows on the declared field. They
compare the trusted value to the effective argument at entry to the
registered tool, the identity it returned before result middleware, and the
proposed answer. The regular field check still compares the proposal to the
served identity. If the tool queried SF but both result and answer say
Boston, the argument row fails for a Boston request. No part of this
comparison interprets the user's prose or checks a downstream service.

If the answer omits the city, the argument and return comparisons still run
when authorized. A wrong query or return still fails. Even if both match,
the city remains required and the answer stays unverified.

Supply up to 32 fields, or 29 with a target. The target reserves
`target-argument`, `target-returned` and `target-answer` as check names.
Use the same field key in the response and the result. The argument key
can differ. Values are compared without conversion. The host must change
revision when its data, target, or grant generation changes and must reject
a retired grant even if the provider reuses an ID. Keep `allowed` synchronous
and side-effect free. It runs through final admission. The receipt's
`values` object is ignored in served mode.

## What can be proved

[Live capture](live.ts) keeps selected scalars private to a fresh native
component. [Projection](projection.ts) requires one successful occurrence
in a complete call list, its exact native address, and the committed tool
body at the corresponding position in the accepted request. Request-only
notes occupy their own positions, including notes restored from a signed
turn. They cannot stand in for a committed tool message. A changed
request, missing call or ambiguous ID cannot substitute another reading.
The check stops at the provider interface. An adapter's internal behavior
and changes inside tool wrappers require separate evidence.

Use a complete compact JSON object as produced by the library, at most
128 KiB. Noncanonical strings, duplicate keys, incomplete results, opaque
placement tickets, caps, hidden fields, redacted runs and unproven resume
legs cannot establish the served fields. Target identity must be an own
data property of the original result. Effect envelopes need their own
identity proof.

Field checks use the values finally served. The reasons `matches-rewrite`
and `differs-from-rewrite` identify a rewritten result. This includes an
explicit replacement or a change in a declared scalar measured both before
result hooks and in the accepted message. A hook can edit the same object in
place. The return check still uses the original identity. An unreadable
value, an edit to an undeclared field or an edit reversed before delivery
cannot by itself establish a change.

[The final stage](../../../core/agent/honesty/verifierStages.ts) points to
each decision in plan order. Reopening the recording reads the existing
report without calling the tool or reader. The new checks store no raw
target, argument, result or answer in their verdicts. Ordinary history and
the host's own logging remain subject to their existing privacy controls.

See [live Agent cases](../../../../test/answer-validation/verification/servedFields.test.ts)
and the [served-field example](../../../../examples/features/140-tool-field-verification.ts).

## Boolean observations

Declare an explicit `{ key: 'active', kind: 'boolean', from: 'reading' }` field. Both true and false are evidence. A string, number, missing observation or expired grant cannot stand in for either. A negative sentence in arbitrary prose still requires a typed declaration. Render the claim from the verified field.

## A reading or a search

A direct reading may still be Known without `target` even if the wrong sensor
was used. The library cannot distinguish that case without an independent
selection. Use the served projection with a trusted target where identity matters.

For a search use `from: 'search'` and a host-defined or user-confirmed `asked`
object for a declared search, or a list of exact places for `coverage()`.
Use only non-sensitive place names authorized for display to this reader.
Change revision with the question. A model proposal alone is insufficient.

The [search fold](search/README.md) runs on both projections. One positive
match must come from a nonempty part of the request. Absence requires a
finished search of at least the request. A positive count or other aggregate
requires a finished search of exactly the request. A missing declaration,
unresolved default or second call cannot satisfy these checks. A served
coverage envelope contributes fields under `result`.

A declared search from MCP supplies no affirmative or negative field proof.
A statement contradicting its own coverage cannot establish a match.
Free-text durations compare by equality. Use resolved intervals for inclusion.
For Boolean and count fields use `coverage()` with a value. `absent()` alone
gives `search-coverage-required`. A host reader may resume a recorded
local lookup from the authenticated checkpoint or use a fresh one after
approval. See [resume requirements](search/README.md). The served reader
still needs the original uninterrupted request.
