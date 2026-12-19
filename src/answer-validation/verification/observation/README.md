**Fold** — verify a structured observation against one authorized reading.

Use [the host example](../../../../test/answer-validation/verification/observation/run.ts)
for scoped readings or [the served example](../../../../test/answer-validation/verification/observation/served.test.ts)
for a numeric column in a typed tool result. Each builds an Agent, validates a
scripted answer, saves a recording and reopens the decision offline. Both plans
use the existing verification routes. Keep the returned setup intact. Attach
your base policy with `.answerVerification({ ...setup, base })`. The default
observes. A base policy in enforce mode withholds a failed or unreachable
comparison. The base validator still owes a real comparison of its own.

## Current values and historical recall

`observationVerification` uses **host-authorized** data. The app supplies a fresh
revision and readers bound to the principal, run, tool and occurrence. Never
index a cross-run store by provider call ID alone. The library checks a complete
call list, one unique successful call per named tool and a matching receipt.
Siblings share a detached reading for one validation. No receipt or an expired
grant leaves the field open. Use non-sensitive field names. Reports retain
fixed reasons and comparison roles. A passing host value has application
attribution. It gives no assurance about the bytes a provider received.

Declare each field by key, subject, unit, scope and tool. Include the same
tool in every current requested item. Use an exact scope
for the observation or forecast interval. Require a particular snapshot on
several fields only if the task needs them from the same batch. For explicit
recall in a tool-free turn, set `historicalOccurrence` to the authorized prior
reading, use its historical scope and omit the current tool from the requested
item. The host must authenticate that prior record under the new grant.
[Across turns](../../../../test/answer-validation/verification/observation/current.test.ts)
shows why an earlier number matching the whole-answer advisory proves too little.

## Freshness and the clock

Give `freshness` an app-chosen `maxAgeMs` and a trusted `asOfMs`. Pass that same
clock to `.time({zone:'UTC'})` and `run({message, time:{now}})` using an ISO
instant or Date for `now`. The recorded decision and clock survive reopening.
The receipt's `measuredAtMs` is the source measurement in Unix milliseconds.
Keep retrieval time separate. A matching period cannot supply a missing value.

For temperature, use `.claims({tempF:{entity:'S1',field:'tempF'}})` and
`agentChecks:['claims']`. The requested item contains
`checkId:'tempF:observation@1'` and, when freshness is declared,
`time:{scope:'noon',checkId:'age.tempF:freshness@1'}`. Both check the same
path. The [five-minute test](../../../../test/answer-validation/verification/observation/freshness.test.ts)
accepts 300 seconds and rejects 301. Older, future, absent and malformed
timestamps have separate reasons. A [permitted partial rendering](../../../../test/answer-validation/verification/observation/dated.test.ts)
can quote an authorized older reading with its measurement time and leave current status
unknown. Never reconstruct an answer after an enforcing refusal.

## Comparing two sources

Set `compare:{tool:'backup',policy:'agreement'}` to require two matching
readings. For `policy:'primary'`, a primary match can pass with
`primary-disputed`. Identify that source and disclose the disagreement when
authorized. With `primary-uncorroborated`, qualify the primary and say the
backup could not be compared. Different subjects, units, scopes or measurement
times cannot establish a conflict. Both policies require one authorized
successful call per source. Repeated calls are ambiguous. A paired occurrence
uses a JSON array of both IDs within the existing 256-character witness bound.

The [source tests](../../../../test/answer-validation/verification/observation/sources.test.ts)
exercise both call orders. Enforcing typed claims still veto a contradiction
from any reading on the same entity and column. To express a source-qualified
claim, choose a source-specific typed identity at the producer or use explicit
comparisons on plain readings. Agreement alone cannot verify an answer.

## A typed fact in the provider message

`servedFactVerification` selects one numeric `facts[]` column by exact entity and
field from a recognized `describedResult`. The same field name is required on
the answer beside `entity`. A matching series value or second fact for that
entity and column makes the selection ambiguous. The original model projection,
the view before result hooks and the accepted provider message must match.
A changed projection, hidden result or missing occurrence loses support.
Ordinary `toolFieldVerification` keeps its own rewritten-field semantics.

Bind the same entity and column in `.claims()`. Use the served check ID
`tempF:served-measurement@1` and the same tool name in the requested item. The host authorizes
the occurrence and revision with `values:{}`. Its supplied values are ignored.
Inspect the claim and served rows alongside the whole standing and parser
history. An unrelated unresolved check can still leave a covered request
**Not sure**. Only render a settled response under current permission.
