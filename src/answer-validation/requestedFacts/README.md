**Fold** — Compare the structured fields a host requested with the final candidate and the checks that actually ran. STAND uses the same recorded coverage live and on reopen.

## Ask for temperature, or temperature and rain

Build the Agent for the current request. Declare both optional mappings with
`.claims()` and enable `agentChecks: ['claims']`. A key required on **every**
turn belongs in the output schema. For this turn the host can add the following
to its existing answer validation options.

```ts
const requestedFacts = {
  requestId: 'station-r3',
  source: 'user-confirmed',
  items: [
    { field: 'tempF', origin: 'app', checkId: 'temperature', tool: 'weather' },
    { field: 'rain', origin: 'model', checkId: 'precipitation', tool: 'weather' },
  ],
} as const;
```

Use `source: 'app'` for a trusted task selection. Use `'user-confirmed'` only
when the person confirmed the **whole list**. A `'model-proposed'` list stays
provisional even if every listed check passes. Keep each suggestion's origin.
A prompt, selected station or successful lookup cannot establish the list.
Choose 1–32 distinct top-level fields with short, non-sensitive names. Use a
new request id and rebuild for a changed request, subject, grant or time scope.
On resume the same plan and mappings must match. The host still controls the
checkpoint and verifies current permission.

## What to compare and display

The host checks the authorized reading for that subject against the final
parsed value. A passing row must have the declared id and exact path, such as
`precipitation` and `/rain`. Give each check a distinct id. An optional
`time: { scope: 'forecast-day-1', checkId: 'period' }` requires a second,
independent comparison at the same path. The host owns the interval denoted by
that scope. A correct interval cannot substitute for a missing measurement.
See the [working field comparisons](../../../test/answer-validation/requestedFacts-integration.test.ts).

Naming a tool requires one identifiable successful call. A failed, skipped or
absent lookup cannot prove there was no matching record. Only a host that saw a
completed search with no match should return `lookup: 'no-match'` on the
matching `not-applicable` row. Ambiguous or incomplete call evidence stays
unavailable. If the requested period has not passed its separate check or a
comparison for the same field failed or was unreachable, the report records
only that the tool returned. A successful call alone cannot establish absence.

For a served result with a trusted target, matching a measurement only counts
toward coverage when the effective argument, original return, served identity
and answer all match the target. A failed or unavailable target leaves the
matched reading unverified. Independent host checks retain their own outcomes.

Read `agent.answerValidation()?.requestedFacts` separately from the validator's
own status. Show the supported part and explain missing facts. Zero and false
are values. An explicit unknown can acknowledge the question while leaving the
fact unverified. The report keeps only whether a reason was supplied. Use a safe
explanation and ask a follow-up only when the person can supply missing input.
Check the actual rendered response separately if the app turns JSON into prose.

Live and saved assessments require the same retained checks for **Known**.
The report binds each row to its role and the delivered candidate. A masked
or missing comparison cannot establish coverage. The digest detects changed
references. The host must still protect the recording.

A partial or provisional list prevents **Known**. A gap alone labels the answer
**Not sure** by default. Use `onGap: 'withhold'` only with `mode: 'enforce'`
to block a gap. Existing validator refusals still apply. Observe mode never
blocks delivery. Omitting the plan keeps the original behavior.

## Select multiple fields from the question

`planRequestedFacts(catalog, question)` recognizes a complete literal frame around one or more named fields. Join fields with ` and ` or `, ` by default. The app can provide other exact separators. Case, whitespace, units and qualifiers matter. Configure only app-approved aliases for a single bound subject and scope. Never build a trusted catalog from model output. The planner does no inference outside the vocabulary.

Only one complete interpretation is accepted. Unrecognized words, repeated fields, overlapping parses and malformed catalogs return `ask`. An approved catalog can have up to 32 fields with 16 aliases each, 16 frames, eight separators and 32 KiB of JSON. The question limit is 2,048 UTF-16 code units. A ready plan is frozen and still needs the same checks as a handwritten plan. See [the runnable example](../../../examples/features/guarded-turn.ts).
