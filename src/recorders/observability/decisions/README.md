**Trace** — project delivered decisions for a single executor leg.

Attach [decisionRecorder](index.ts) from `agentfootprint/observe` with `.watch()`.
The [projection](projection.ts) keeps stage and source addresses, rule positions,
allowlisted outcomes and counts. Request bodies, identities from the caller and
values from the model stay outside it. Protect stage and log names like the rest
of a recording. Limit one recorder to one runner.

The default limit is 128 rows per leg, adjustable from 1 to 1,024. Read after
deferred observers drain. Save each leg before starting the next. `omitted`
counts local refusals only. An end event describes the executor boundary.
It cannot establish that every upstream event arrived. A crossed run or a
second end marks the trace incomplete.

Enable `recordGatewayAttempts` on the Agent to observe real gateway sends.
Each send is one native observed attempt. The adapter reports completion
when it has assembled its answer, before yielding a final streaming chunk.
This cannot establish whether a remote system acted after a timeout.
