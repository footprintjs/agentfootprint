**Mixed** — bind requests and return a single checked report.
The Map in `types.ts` declares the host contract. The Walker in `index.ts` executes the bound list and checks permissions again before delivery.

# Finding evidence

Call `findEvidence` once for all authorized facts in a turn. The host authenticates the question, finder catalog, effective tool arguments, result identities, typed negative rows and grants. A self-reported model claim cannot serve as a grant.

- [Policy](policy/) selects a versioned finder and assesses actual search coverage.
- [Flow](flow/) checks authority, charges one shared budget and permits one opt-in recovery per fact. The flow is lazy loaded.
- [Replay](replay/) follows the recorded decision. Store the proof separately from its trusted pin. Never forward the private proof to the model.

The projected fields describe observations. Verify any computed statistic separately. Use the [runnable example](../../../examples/features/154-finding.ts) and [flow tests](../../../test/answer-validation/discovery/flow.test.ts).

## Which places were checked

Set `scopes` to the places required for the fact. Use only names supplied in the question or approved by the app for display. The first read checks one place. An approved follow-up may check one more or retry the first. With three or more required places, the finder can never report `absent-in-scope`.

The field lists places in request order. `readScopes` includes each place with an accepted receipt once, even for a failed or partial read. `unreadScopes` lists places never dispatched. When dispatch starts but supplies no accepted receipt, `unconfirmedScope` identifies that attempt. An earlier read of the same place still counts. `gapScope` identifies the place behind the assessment reason when available. Check `status` and `reason` before interpreting the result. An empty list of unread places alone cannot establish absence.

The projection uses only the pinned app or user-confirmed request. A model proposal exposes no names in these fields. Keep proofs private.
