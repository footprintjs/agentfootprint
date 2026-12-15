**Fold** — compare each required answer field against a value from one scoped tool result.

[The plan](index.ts) chooses an exact comparison from the host's field type
before the answer arrives. The field key names a top-level JSON property and
one recorded decision. Several keys can use the same comparator. A missing
field stays required. The caller's output schema limits any additional fields.

[The reader](source.ts) binds the source to this validation's tool calls.
Only a complete history with one successful named occurrence qualifies.
For a tool-free child, the host instead supplies the parent occurrence and
holds the exact authorized projection. Missing or ambiguous evidence cannot
become a match. The [runner](../run.ts) checks permission through admission
and [the final stage](../../../core/agent/honesty/verifierStages.ts) records
the resulting decisions in plan order.

See the [runnable example](../../../../examples/features/140-tool-field-verification.ts)
and [regression tests](../../../../test/answer-validation/verification/toolFields.test.ts).
