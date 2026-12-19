**Mixed** — select a finder and assess coverage.
The Map in `types.ts` declares the required facts. The Fold in `assess.ts` checks the effective result of each search.

# When is a lookup sufficient?

The policy reads a host-bound request, a catalog and current receipts. It performs no I/O.
The surrounding flowchart owns dispatch, access checks, retry budgets and retained attempts.

## Select one finder

The app declares or confirms the whole request before execution. A model proposal needs
confirmation, even if all of its fields match a registered route. Match the task, version,
metric, intent, source revision, unit, predicate and exact set of scopes. The request
determines search order. Highest priority wins. A tie at the top leaves the request open.

Use unique finder IDs and one to 32 distinct, named scopes. Bind each ID to one meaning
within the pinned revision. A scope names the full authorized slice, including filters
the framework cannot interpret. A change to the mapping or predicate needs a new binding.
The policy rejects sparse lists, accessors, masked IDs and unknown request fields.

## Assess the current reads

The host binds the actual tool, permission and result occurrence before assessment. Supply
one current receipt per scope. Keep earlier attempts for replay. A replacement receipt
must describe the entire effective read, including any remaining gaps.

Every window is half-open. The source snapshot time and the comparison clock use Unix
milliseconds. The optional age limit applies to the snapshot. The host must assess
per-observation freshness separately if the task requires it.

Use one counting basis throughout a receipt. Of the rows examined, some match the
predicate. Of those matches, some may supply all inputs needed for a calculation.
A zero in the last column alone says nothing about whether observations exist.
A missing usable count leaves a calculation partial. It cannot erase a known positive
match or certify an exhaustive negative.

| Question | Sufficient evidence |
| --- | --- |
| Does any match exist? | One authorized match with the required identity, scope and freshness. |
| Is a measurement ready to check? | Complete coverage in every required scope and usable inputs for each match. |
| Were there no matches? | Each required scope was checked completely and independently established a typed negative on the exact occurrence. |

The host supplies the trusted check row from the library's typed negative checker.
An established `none` or `not-found` can apply to a subset. The separate complete and
gap flags must also cover the requested scope. A check about list completeness cannot
establish absence. The policy checks the row's shape, tool and canonical result identity.
It cannot authenticate a fabricated host receipt or infer a missing requirement.

A complete search with no matches and no typed proof can lead to another requested
scope. A transient failure can propose the same read again. An unresolved identity
requires a trusted mapping. Ambiguity calls for clarification. Every proposal still
needs fresh permission. A finding leaves the actual answer and its values to STAND.

[Selection, coverage and negative controls](../../../../test/answer-validation/discovery/policy/)
