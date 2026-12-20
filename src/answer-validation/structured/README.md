**Fold** — compare structured answers using their original JSON and retain the distinctions a parser can hide.

# Replay structured answers

This module is opt-in and has no runner state. Start with each original answer
string. A prior plain JSON parse can discard duplicate keys or round a decimal,
and a subsequent object inspection cannot recover either fact.

`original.ts` shares the source check with the agent's parser history. It reads
only text already parsed as complete JSON. A duplicate key decreases the
member count, including when one spelling uses an escape. The shared decimal
reader in `src/lib/decimal.ts` compares each numeric token to its JavaScript
round trip without a rounding allowance. The bounded copy rejects negative
zero and nonfinite numbers. Unknown input stays distinct from an admitted
`null`, `false` or zero.

`decode.ts` admits bare JSON by default. Only an explicit `allowJsonFence: true`
enables a single whole-answer JSON-labelled fence. Native agent answers use
the bare form. Instruction mode retains its own wrapper policy.
Comparison uses the sorted canonical form after
admission on both sides. The object adapter snapshots the key order and the
row before checking exact membership. An ordered result represents a
host-declared projection. It supplies no evidence of delivery or correctness.

Limits apply to ordinary data. The host owns the key list and the field schema.
Typed JSON checks cannot authenticate a source, stop Proxy traps or recover
a value that a parser changed before the host recorded it.
