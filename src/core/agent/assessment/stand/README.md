**Fold** — one decision for the live answer, the saved record and the answer account.

The [assessment flow](../README.md) gathers evidence. [Composition](../compose/stage.ts) hands this module the admitted summary. [The decision chart](chart.ts) reads each predicate only when its branch needs it.

```mermaid
flowchart TD
    W{Required evidence withheld?} -->|Yes| N[Not assessed]
    W -->|No| R{Any reason?}
    R -->|Yes| A{Input requested?}
    A -->|Yes| Ask[Ask]
    A -->|No| Warn[Not sure]
    R -->|No| S{Enforced support for all values and requested facts?}
    S -->|Yes| K[Known]
    S -->|No| C{Every value compared?}
    C -->|Yes| U[Consistent]
    C -->|No| N
```

Only an enforcing validation report bound to the answer bytes can supply support here. A comparison in observation mode may identify a problem. Passing in that mode can yield “consistent” at most. The [private verifier adapter](../../../../answer-validation/verification/README.md) runs before assessment. Its optional imports share the comparison deadline.

`standingFor` and `explainStanding` use the same decisions. The latter reconstructs a path from a complete, trusted assessment and declines a mismatched verdict. It records only branch IDs, booleans and destinations. It cannot prove which callback ran or grant access to a witness. Use existing check and reason pointers for evidence. Never pass raw saved data directly to this internal reader.

The enclosing FootPrintJS stage remains `AssessAnswer`. Its synchronous decision chart shares the replay implementation and adds no nested copy of the conversation. No model, artifact fetch, plugin execution or public export is needed to follow this path.

On an enrolled plan, [verifier decision stages](../../../../answer-validation/verification/README.md#inspecting-an-enrolled-decision)
precede the fold. Each points into the committed validation report without
changing delivery, adding a comparison or evaluating a witness during replay.
