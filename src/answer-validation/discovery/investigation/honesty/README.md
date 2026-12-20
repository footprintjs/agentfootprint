**Walker** — coordinate the three review stages for an admitted claim and at most one replacement.

# Finding review

This chart reviews one declaration against the existing finding. The session checks the host's authority and proof before the chart runs and again before returning a decision. It accepts one distinct replacement after a revision request. The review has no tool or provider access.

| Native subflow | Input | Output |
| --- | --- | --- |
| [Declaration](declaration/README.md) | An admitted draft | The model's assertion about the requested fact |
| [Observation](observation/README.md) | A current scoped finding | The evidence category independent of the assertion |
| [Verdict](verdict/README.md) | Assertion, evidence and remaining attempts | Supported, unresolved, revise or withheld |

The parent maps only the claim, evidence category and remaining budget. The host retains the original and replacement decisions separately and controls delivery. A request to revise is never counted as a correction. Verification describes agreement with the authorized record. It cannot establish the model's private beliefs.

## Revisit a finding

The agent loop owns execution. The [parent chart](flowchart.ts) can run again for a revised declaration. Each run compares a single requested fact with the same scoped observation, after the [session](session.ts) rechecks the proof and current access. Review cannot widen a search. A change in the requested scope needs a new investigation.

- The [context binding](../context/README.md) separates cited sources from what the host supplied.
- The [hypothesis test](../challenge/README.md) describes a prediction before an authorized recovery.
- The [finder](../../flow/README.md) owns execution, coverage and recovery. A missing observation can leave a question open.
- The verdict identifies the role to revisit. The caller keeps the original verdict, makes at most one replacement and checks it again. Delivery remains subject to the host's access and verification policies.

For example, an incomplete search can contradict a claim of absence. A revised declaration of uncertainty resolves the disagreement while leaving the requested fact unresolved.

## Retaining an authorized review

The host can use `checkWithRecord` in place of `check`. The two methods share the original proof, the deadline and the single replacement. Keep the returned record alongside the trusted pin, under the same access checks as the proof. The reason is for host diagnostics only. Failed access, invalid input or an incomplete execution cannot disclose an earlier attempt. An unavailable observation alone says nothing about how many calls ran.

The replay contains only typed claims, evidence categories, the executed branch and its route. A replacement follows the recorded repair in the same session. The reader checks the verdict subflow's last commit against the route. It never derives a missing branch from the output. A stop before a decision discloses only its phase. Bind the stored bytes to the host's authenticated occurrence and invalidate the view on access loss. The replay has no authority of its own.
