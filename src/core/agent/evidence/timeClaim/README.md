**Fold** — Compare one declared interval with the requested, queried, retained and sampled periods of an authorized read.

The existing Route decision asks [the checker](../timeClaim.ts) about one host-declared interval on each draft. It never authorizes a new tool call. The host binds the subject, measurement and revision to the exact native occurrence and projects only that claim from the actual draft.

- [Evidence](evidence.ts) joins the current turn's unique dispatch, successful native settlement, trusted control or confirmed window, judged period and original declaration. Only a declared read proves what was queried. The existing period conversion preserves the source step and exact endpoint.
- [Delivery](served.ts) checks the actual tool bytes at the [history positions retained by this request](../timeClaimServing.ts). A removed, conflicting or rewritten period cannot establish support. An unproved request projection, including `recordReceipt: false`, leaves the check unavailable. The shared compact JSON reader admits up to 128 KiB.
- [Projection](projection.ts) detaches a strict half-open interval. A lexical exemption identifies only the numeral at the supplied UTF-16 position, with a matching positive whole duration in seconds, minutes, hours, days or weeks. It never searches for another occurrence.
- [The disclosure](../../../../time/claimLine.ts) uses admitted instants only. The same formatter reproduces the line from a saved decision.

A retention gap can coexist with a supported claim about a shorter period. Missing, contradictory or untrusted evidence cannot establish support. A known narrow read can still disprove a claim when retention is unknown. Continuous observations require separately attested sample coverage. A retry rechecks permission and reuses the original sample bounds for that occurrence. A repair needs a changed, now supported interval on the same claim and occurrence, with the same underlying evidence. Explicit removal and unrecognized wording are separate outcomes.

[Tests](check.test.ts) cover the four interval sources, precision, ambiguity, permissions, settlement, callbacks and the scope of a repair.

## Check the time covered by an answer

A source may keep a whole day of data while a query reads only its last hour.
The word “day” and the number 24 in a question cannot settle what the tool read.
Declare one interval with `timeClaim` when your host knows which measurement a
reply describes. Omission keeps the existing names and numbers check.

In this example the host supplies the trusted window and recognizes two exact
sentences for one reading. Its `authorized` callback must verify the current
grant, the full native call occurrence and the measurement at the declared
revision. A provider call ID alone can repeat.

```ts
import type { TimeClaimOptions } from 'agentfootprint';

const day = { from: '2026-12-17T00:00:00Z', to: '2026-12-18T00:00:00Z' };
const hour = { from: '2026-12-17T23:00:00Z', to: day.to };

function reading(authorized: TimeClaimOptions['allowed']): TimeClaimOptions {
  return {
    id: 'reading', tool: 'read', subject: 'Lab', metric: 'latency',
    unit: 'ms', aggregation: 'mean', revision: 'r1',
    allowed: authorized,
    read(draft) {
      if (draft === 'The reading applies to all 24 hours.') {
        return { ...day, durationStart: draft.indexOf('24') };
      }
      if (draft === 'The reading applies to only the final hour.') return hour;
      return undefined;
    },
  };
}
```

Use `.time({ zone: 'UTC' }).namesAndNumbersFromEvidence({ posture: 'guard',
timeClaim: reading(authorized) })` and pass `time: { now: day.to, window: day }`
on the request. The tool declares its period form and returns its inclusive
`period.queried` and `period.held` through a described result or a coverage
envelope. For dynamic tools enable both `.inputsLayer()` and `.resultsLayer()`.
Keep the native answer layer enabled. Combining this check with
`.answerLayer(false)` fails at build time.

- Give the host callbacks a single claim per turn. They receive the same frozen
  binding as their second argument. The host owns the association between that
  binding and the exact authorized occurrence. Use a non-sensitive claim ID.
- Project the interval from the actual answer. Use ISO instants with offsets
  and an exclusive end. Return `null` for explicit removal and `undefined` for
  wording you cannot recognize. Only the exact duration numeral at a matching
  UTF-16 offset can skip lexical checking. Other quantities still face it.
- For continuous measurements supply `samples(call, binding)` from a trusted
  source. Return an interval or `undefined` when unavailable. A retry reuses
  the first approved bounds and checks permission again. Retention alone
  establishes no sample coverage.
- The checker needs one successful call and evidence that its period reached
  the answering request. Protected data, dropped receipts, changed periods,
  ambiguous calls and missing declarations cannot establish support. A known
  narrow read can still disprove a broad claim when retention is unknown.

The default `assist` flags a contradiction and shows the scope without another
call. `guard` and `rails` share one tools-off correction with the value check.
Guard can deliver a flagged answer. Rails withholds a continuing contradiction.
An unknown interval alone is flagged with an empty `unsupported` list and spends
no correction. Independent validators still apply.

With `.outputSchema()`, `read` receives the canonical JSON of the parsed answer.
Use a bounded, lossless JSON result. Negative zero, unsafe integers and rounded
input numbers fail admission. Route owns schema parsing and the one shared
correction, including with reliability enabled. Reliability still handles
provider failures. Its schema retry rules do not pre-parse this candidate.
Rails also withholds an exhausted schema failure from return and streaming.
The scope line stays in assessment data so structured answers retain their shape.

Inspect `agentfootprint.agent.evidence_checked` and `assessment.timeScope` for
the decision, reason and admitted intervals. Only a corrected interval supported
on the same evidence earns `repaired`. A removal, caveat or lexical pass alone
does not. See [the checker](../timeClaim.ts) and the
[public caller tests](../../../../../test/core/agent/evidence/time-claim.test.ts).
