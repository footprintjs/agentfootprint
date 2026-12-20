**Mixed** — run one bounded search per requested fact.
The Walker in `chart.ts` and `dispatch.ts` executes the approved route. The Fold in `verify.ts` retains the evidence supported by the attempts.

# Finding flow

The host binds a complete plan before the first await. Every fact runs a native FootPrintJS graph. The read and the bounded return are explicit branches. Each dispatch consumes one read plus its host-defined cost even when it fails. The host enforces cancellation inside the operation.

The initial scope is first in request order. Recovery is opt-in. The same effective input can run again only after a recorded transient failure. For other repairs, the host maps an approved action to a distinct read within the same obligation and supplies a replacement receipt covering the full effective scope. Results from separate attempts are never summed.

An incomplete scan with zero matches still establishes how many records were examined. A replacement that examines fewer records cannot establish absence for the full scope. The host must attest the actual coverage even when counts agree.

When the source revision stays fixed, `refresh`, `find-inputs` and `read-missing-portion` must cover the earlier measurement scan. Expiry makes the earlier readings unusable for the answer. The counts still set the minimum coverage for a replacement with the same revision. A smaller replacement leaves the measurement unresolved.

The graph records the finding decision. The turn checks access and freshness again before releasing any fields. Strict delivery suppresses every field and every proof if one fact remains open. Missing proof disables explanation. It cannot establish absence.

## Selecting recovery

The first recover stage receives an assessed gap. The plan must allow the
corresponding action before any strategy runs.

| Evidence gap | Built-in action |
| --- | --- |
| Another requested scope remains unchecked | `next-scope` |
| Identity is unresolved | `resolve-identity` |
| A read failed transiently | `retry-same-scope` |
| A reading is stale | `refresh` |
| A calculation lacks inputs | `find-inputs` |
| Only part of a scope was covered | `read-missing-portion` |

The host can register up to 64 plain strategy objects. Use synchronous, pure
functions and non-sensitive ID and version strings of 1 to 64 characters.
Start with a letter or digit and use only ASCII alphanumerics, dots,
underscores and hyphens. Each pair must be unique. The registry is captured
before the first await. Authority to inspect the receipt is checked again
before each callback. Callbacks are trusted code and must never perform
reads or change access themselves.

The unique highest-priority match wins. No match keeps the built-in action.
A per-fact pin tries only the specified ID and version. Ties, missing or
ineligible pins, invalid choices and callback errors stop recovery.
Return `'ask'` to request clarification, `'stop'` to decline, or `'default'`
to keep the action. An explicit choice must preserve the action. Only
`next-scope` can substitute another unexamined scope in the request.

The host can use `read.recoveryStrategy` in its authorization and dispatch
adapters. A choice cannot grant access, reset a budget, widen the request,
or declare absence. The next read goes through the ordinary gate and
evidence checks. See `examples/features/154-finding.ts` for both modes.
