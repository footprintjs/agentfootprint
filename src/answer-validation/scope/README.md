**Fold** — Show which comparisons earned Known for this typed answer.

```ts
const verdict = await agent.assessment();
if (verdict?.standing === 'known' && verdict.support?.scope) {
  showBesideAnswer(verdict.support.scope.summary);
}
```

With a passing temperature check and no forecast comparison, the summary can say
“Known for tempF under the app’s check.” A passing comparison covers one field.
It establishes neither an answer to a second question nor the accuracy of the source.

- [fields.ts](fields.ts) records a category on each eligible comparison after
  validation and access checks. It requires a present scalar with a simple,
  top-level field name. Use non-sensitive field keys. Only an enrolled verification
  slot can earn a provider, reader or target label. For a requested fact, only its declared value
  comparison can supply this label. Period and shape checks at the same path
  cannot replace a hidden or unavailable value source.
- [read.ts](read.ts) groups those sources and zero-based check indexes by
  field. The indexes refer to the corresponding validation report. The
  summary stays beside the answer, so a JSON consumer receives the same bytes.
  `assessAnswer(recording)` reads the same rows without another tool or model call.
  Older recordings and unavailable rows provide no additional detail.
- A match against a rewritten tool message describes the message submitted
  to the model. Parser edits are a separate question. A requested source,
  an optional field, or agreement with an unscoped claim alone earns no label.

[Assessment](../../core/agent/assessment/README.md) · [Tool fields](../verification/fields/README.md)
