**Support** — private period-conversion helpers; callers own the tool selection and reader-facing result.

# Period conversion helpers

The public [`convert.ts`](../convert.ts) facade keeps its declarations,
documentation and exact-before-wider search. The read-back door re-exports the
shared reader from this folder.

| Module | One responsibility |
| --- | --- |
| [`calendar.ts`](calendar.ts) | Calendar arithmetic, wall/date spelling and unique calendar instants. |
| [`instants.ts`](instants.ts) | Millisecond instants and absolute half-open window ranges. |
| [`bounds.ts`](bounds.ts) | Form zones and the existing bound write/read conversion table. |
| [`lookback.ts`](lookback.ts) | Exact look-back spelling in the form's declared units. |
| [`exact.ts`](exact.ts) | Assemble one form's arguments, including the declared bound writer. |
| [`declaredBounds.ts`](declaredBounds.ts) | The declared ISO/wall grid, inclusive tick arithmetic and shared read/write codec. |
| [`readBack.ts`](readBack.ts) | Read each form shape and verify that the outgoing period arguments agree with the selected declared interval. |
| [`declaredResolution.test.ts`](declaredResolution.test.ts) | Cover both endpoints, consumer digit limits, mixed forms, widening and cap refusals. |
| [`widen.ts`](widen.ts) | Covering day/look-back conversions and their extra ranges. |
| [`covering.ts`](covering.ts) | A confirmed look-back for a length-only form: its value before dispatch and the covering value at dispatch. |
| [`convert.test.ts`](convert.test.ts) | Public composition across rounding, DST, form caps and retention. |

```mermaid
flowchart TD
  T[convertForTool] --> F[Judge tool facts]
  F -->|allowed| E[convertExact: declared form order]
  F -->|refused| R[Return the fact refusal]
  E --> X[exact: convert one form]
  X --> B[bounds and look-back spelling]
  E -->|no exact form| W[convertWidened]
  W --> D[widen: covering day or look-back]
  D --> C[Calendar and absolute instants]
  W -->|no form fits, confirmed look-back| S[covering: length-only form, lengthened at dispatch]
  W -->|no form fits| N[Multi-day or no-form refusal]
  Q[readBack] --> I[Inverse bounds and declared zone]
  I --> C
```

The diagram documents existing calls and decisions; no runtime chart is added.
The facade retains its per-form cap search. `bounds`, `lookback`, `exact` and
`widen` read the shared calendar/instant units; none imports another stage or a
neighbouring sealed folder. Grammar stays in the existing parent time modules.
References to facade contracts are type-only and add no runtime cycle.

The original Stage A split moved private declarations whole, with bodies and
comments preserved. Public functions, types, re-exports and JSDoc stayed in the
facade. The declared format now uses the same form order and reuses the
existing read-back door for both conversion and final dispatch.
The original cases remain in [`test/time/convert.test.ts`](../../../test/time/convert.test.ts)
and [`test/time/widen.test.ts`](../../../test/time/widen.test.ts).
