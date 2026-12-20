**Lens** — render authorized conclusions for the person reading a settled answer.

# Rendering a settled answer

These readers consume the final validation report and the exact canonical JSON
returned by a successful run. Use an authenticated record of that same delivery
on replay. Keep an enforcing refusal, error, pause or cancellation out of the
answer channel. Neither reader recovers text from an event or retries a lookup.

The digest ties a candidate to its bytes. Identical answers can occur on two
different turns. The host must bind the report to the correct run, request,
attempt, subject, time and authorized source occurrence, maintain the integrity
of saved records, and check access each time the person opens a result. Use
plain data. The reader bounds each report to 1 MiB and the content string to
1,048,576 UTF-16 code units.

## Requested facts

Pass a label and optional unit from the app's approved display vocabulary.
Use a positive noun for boolean fields, such as `rain`. A true or false answer
then reads as a report of rain or no rain. Only verified numbers and booleans
can contribute a value. For a complete rendering require `valueShown` on every
requested field. A check summary alone leaves it false. The reader ignores
the model's explanation even when `explained` is true. A small set of recorded
comparison codes selects fixed phrases. No diagnostic text is copied.

```ts
const parts = explainRequestedFacts({
  content, // exact successful result of agent.run(...)
  report: agent.answerValidation(),
  authorize(field) {
    if (!mayDisplay(field)) return undefined
    const scoped = currentRecordCovers(field)
    if (field === 'tempF') return { label: 'temperature', unit: '°F', scoped }
    if (field === 'rain') return { label: 'rain', scoped }
    return undefined
  },
})
if (parts) showPlainText(parts.map((part) => part.text).join(' '))
```

The two permission functions belong to the host. Set `scoped` only if the
complete record covers this question, including the designated lookup for
the field. If the field label is public but the scope is uncertain, return
`scoped: false`. Withhold the field altogether if access was withdrawn.
A missing answer or report yields no rendering.

For `observationVerification` a disputed or uncorroborated primary value
is identified as the primary reading. Set `discloseComparison: true` on the
field only when the viewer may also know the comparison outcome. This adds a
short notice without naming the other source or showing its value. Even with
that grant, incompatible observations cannot produce a disagreement notice.
The same rule applies to scalar delivery without a requested list. If a passing
observation loses its comparison code, withhold its value. Under the agreement
policy, an observed conflict or an inconclusive comparison leaves the value
unverified. The authorized explanation distinguishes those outcomes without
quoting either measurement. An enforcing refusal still produces no answer.

The requested-fact fold already distinguishes an absent lookup on a complete
record, a proposal that never ran, a failed execution, and a returned result.
Multiple calls to the designated tool, including a failure followed by success,
leave the occurrence ambiguous under this contract. The reader never infers
retries, timeouts or an absence of matching rows. An explicit `no-match` requires
the host's matching declaration. Only the checked field may contribute a value
beside a gap. Keep the whole answer's STAND label visible.

## Negative claims

A typed `kind` selects the assertion to check. Even `kind: 'none'` can accompany
an inconclusive verdict. Read the claim, the corresponding validation row and
the statement as a unit. For example, after a successful incident search the
host can use the following pattern.

```ts
const display = renderNegativeClaim({
  content,
  report: agent.answerValidation(),
  negatives: agent.answerNegatives(),
  index: 0,
  authorize: (claim, index) => mayDisplaySearch(index, claim),
})
if (display) showSearchResult(display.badge, display.text)
```

The host's `mayDisplaySearch` must approve the entire statement for this
person and the exact authorized search scope. The library's statement can
quote search arguments, tool names, contrary rows and coverage limits. Render
it as plain text in full. A failed or unresolved search delivered under
`state-searched` retains its explanation and a **Not sure** badge. A missing
grant, altered statement or withheld answer yields neither text nor badge.
**Established** applies to the specific statement within its stated limits.
Neither reader changes the wire format, assessment, or delivery policy.

A returned lookup proves only that the tool responded. A shared lookup can return one field while another is missing. For an omitted value the reader reports the verification gap without claiming that the source supplied or lacked that field.

### Reopening absence evidence

A scoped no-match carries a digest of the candidate and the ordered comparison
roles. An established negative carries a digest of its full result occurrences.
This prevents another check at the same index or another run at the same ordinal
from silently replacing the original evidence. Older reports without those
bindings cannot reopen a no-match or an Established badge. The host must still
authenticate the records and authorize display.
