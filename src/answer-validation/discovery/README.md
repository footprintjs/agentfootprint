**Mixed** — bind requests and return a single checked report.
The Map in `types.ts` declares the host contract. The Walker in `index.ts` executes the bound list and checks permissions again before delivery.

# Finding evidence

Call `findEvidence` once for all authorized facts in a turn. The host authenticates the question, finder catalog, effective tool arguments, result identities, typed negative rows and grants. A self-reported model claim cannot serve as a grant.

- [Policy](policy/) selects a versioned finder and assesses actual search coverage.
- [Flow](flow/) checks authority, charges one shared budget and permits one opt-in recovery per fact. The flow is lazy loaded.
- [Replay](replay/) follows the recorded decision. Store the proof separately from its trusted pin. Never forward the private proof to the model.

The projected fields describe observations. Verify any computed statistic separately. Use the [runnable example](../../../examples/features/154-finding.ts) and [flow tests](../../../test/answer-validation/discovery/flow.test.ts).
