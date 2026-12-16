**Fold** — compare each required answer field against the host's reading of one scoped tool call.

[The plan](index.ts) chooses an exact comparison from the host's field type
before the answer arrives. The field key names a top-level JSON property and
one recorded decision. Several keys can use the same comparator. A missing
field stays required. The plan is closed: a top-level field that no requirement
names and no base check compared leaves the report unverified
(`undeclared-field`), whatever the caller's output schema admits.

[The reader](source.ts) binds the source to this validation's tool calls.
Only a complete history with one successful named occurrence qualifies.
For a tool-free child, the host instead supplies the parent occurrence and
holds the exact authorized projection. The comparison is with what the host's
reader returns, never with the tool result the run recorded: the host answers
for the two being the same, and in parent mode for the occurrence too. Missing
or ambiguous evidence cannot become a match. The [runner](../run.ts) checks permission through admission
and [the final stage](../../../core/agent/honesty/verifierStages.ts) records
the resulting decisions in plan order.

See the [runnable example](../../../../examples/features/140-tool-field-verification.ts)
and [regression tests](../../../../test/answer-validation/verification/toolFields.test.ts).
