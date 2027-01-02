**Fold** — Read the outer result

A fold over one saved run. `evidence.ts` checks run identity, capture completeness
and ownership. The outer runner's versioned event goes to `outcome.ts`. An
ordinary Agent's root configuration and matched start and end go to `agent.ts`.
Only the original saved events supply text. No model call or private state
is consulted. The shared chart digest supplies the fingerprint for Agent
recordings that still carry their chart.

A completed run can lack a text answer. Refused drafts, partial fragments
and protected values must stay out of comparisons. Ambiguous runs, malformed
records and incomplete successful envelopes produce no result. Saved input is
plain data. The reader accepts timelines of up to 100,000 events.
