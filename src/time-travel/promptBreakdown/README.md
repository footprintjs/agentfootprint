**Fold** — explain a prepared request from its recorded measurement and component witnesses.

Start with `index.ts`, the optional observer for one recorded call. It uses the receipt's JSON measurement and joins to the usage reader by the receipt's run and epoch within the same recording. A positive redaction marker withholds the projection before any component is reconstructed.

`provenance.ts` compares each rebuilt component with the witnesses that the call committed. Message attribution requires a matching position, role, content and recorded source. A skill delivered in a tool message can therefore count as skill content. An unclassified piece, a request-only layout or a cache rewrite can leave bytes unassigned.

`sizes.ts` adds escaped text content and the prepared tool slot. Remaining bytes include JSON syntax, other fields and unattributed content. The estimate uses the context ledger's UTF-16 length heuristic. Rounding each group independently can produce a different sum from rounding the total.
