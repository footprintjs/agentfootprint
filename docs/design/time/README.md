# Time as one library layer

**Unreleased amendment, 2026-11-06:** the current time-reply direction is in
§ 6.4. The earlier design and implementation record below is historical where
it differs: one meaning confirmation remains; an extra zone question is needed
only when the zone can change the interval. This amendment is not a release or
a claim that its required compatibility and hosted gates have passed.

**Design and implementation plan, 2026-09-29, revised twice the same day to apply one review in
full (§ 15). Nothing in it is built. Every question in § 14 is open and carries a recommended answer; the owner
decides.**

| Page | What it holds |
|---|---|
| [README.md](README.md) | this page: the problem, the model, the clock, the reader, the ask, tool capabilities, results and datasets, the checks, the consumers, the configuration, the contract, the plan, the questions, the review record |
| [research.md](research.md) | how 19 other systems handle time, with sources; what we borrow and what we avoid |

- Written against agentfootprint 9.127.0 (`c05834a1`) and the honesty design in
  [../honesty/](../honesty/README.md), whose laws this page keeps unless it says otherwise.
- Code is cited as `file · symbol`. Paths are under agentfootprint's `src/` unless they start with
  `host:` (the host app that field-tests the library), `viz:` (vizfootprint, the dashboard engine)
  or `lens:` (agentfootprint-lens). The agent loop's folders are written short: `coverage/`,
  `arguments/`, `evidence/`, `results/`, `assessment/` mean `src/core/agent/<folder>/`.
- **In flight** marks work on an unmerged branch: the declared time axis
  (`feat/dataset-time-axis`, `artifacts/timeAxis.ts`), the gate's person-values fix
  (`fix/person-values-normalized`), and the host's future-window and tool-capability fix.

## For the owner

> **Decided 2026-09-30.** The owner approved the design and every recommended answer in § 14 (TQ1–TQ26), and asked for it to be implemented in the order of § 13. Any answer can still be reopened.

1. **What is broken.** Time is read in several places today, by the library and by the app, and
   they disagree: one part accepts a date another refuses, a date in the future got through, a tool
   was sent a window it cannot read, and charts guess which column is the time.
2. **What changes.** All of it moves into one place in the library. The app says what "now" is and
   which time zone the person is in; the library reads the person's time words, asks when they can
   mean two things, turns the window into the form each tool needs, and writes down every step.
3. **What stays the same.** An app that does not switch this on sees no change, except that two
   impossible dates (30 February, hour 24) are no longer passed to a tool.
4. **Decision 1 — may the library read people's time words? (TQ1)** Recommended: **yes**, but only
   through a reader the app switches on, and when the words can mean two things it asks the person
   instead of picking.
5. **Decision 2 — how small is the first version? (TQ23)** Recommended: **small**. The app sets the
   time zone, the reader, and two rules (the order of day and month, and a missing year); every
   other behaviour is a fixed careful rule until a test shows it needs a switch.
6. **Decision 3 — the model uses a different window from the person's. (TQ6)** Recommended: **let
   the call run and record it**; the answer then says "not sure" about the person's window. Blocking
   the call stays optional, because comparing with yesterday or zooming in is normal work.
7. **Decision 4 — where does the time zone come from? (TQ10)** Recommended: **from each run**, so
   every person keeps their own zone, with an app-wide fallback; never the server's zone, and a run
   with neither is stopped.
8. **Decision 5 — dates in the future. (TQ24)** Recommended: **each tool says whether it can read
   the past, the future or both**; a log store says "past", so a future window is refused with a
   plain reason instead of quietly returning nothing.

---

## 1. The problem

### 1.1 In the owner's words

Time keeps breaking, piece by piece, in a real app, and the library is meant for every app, not
the one that found the breaks. The owner asked for **one** universal solution in the library, driven by configuration, with a
pluggable strategy where language or locale matters, and asked how it serves tool arguments,
reports, the side panel, vizfootprint and the metrics dashboard.

### 1.2 The seven field breaks

| # | What happened | Where it lives today | Owner today |
|---|---|---|---|
| 1 | The person's words ("10/09/26 8 AM to 8:40 AM PST", "yesterday morning") are read by app code | `host:be-server/timeContext.ts` (369 lines) · `prepareQueryWindow`, `finishQueryWindow`, `readClockRanges`, `numericReadings`, `zoneMismatch`; `host:be-server/queryWindowFlow.ts` (170 lines) · `createQueryWindowFlow` | the app, English and US only; arms for one source's tools only (a text match on that source's name) |
| 2 | A refused answer was re-asked in silence, in a loop | `tools/inputRequest.ts` · `InputRefusal`, `InputRepeat` | **fixed** in 9.127.0 |
| 3 | A date in the future was accepted | in flight on the host · `timeContext.ts` · `FutureWindowError` | the app, one flow only; a model-chosen argument or a library ask is never checked |
| 4 | A tool that takes only a look-back (`window` pattern `^-?[0-9]+[smhdw]$`) was given an absolute window | `host:py-tools/server.py` · `_DUR`; in flight `host:be-server/windowCapability.ts` · `windowCapability` (probes the schema's `pattern` with sample strings), `coveringLookback` | the app, inferred by regex probing; the widening is unrecorded |
| 5 | Charts are not drawn as time series; the panel guesses the time column | `host:be-server/web/src/artifacts/autoSpec.ts` · `TIMESTAMP_FIELD`, `DATE_SHAPED`; `chartSelection.ts` · `formatBound` (UTC only) | the panel's guess; epoch seconds are never temporal |
| 6 | Sources on different clocks (UTC, UTC−7) are compared by eye | `host:py-tools/server.py` · `_epoch_str` (formats in the sidecar host's local zone and never names it); `viz:src/def/series.ts` · `SeriesPoint.t` (ISO strings compared lexicographically) | nobody |
| 7 | The evidence gate flags the person's own time values once normalised (8 AM → 8:00) | `evidence/extract.ts` · `classifyToken`; in flight `fix/person-values-normalized` | a clock-spelling table private to the gate |

Break 2 is closed. The other six have one cause: **time has no owner**. Each piece solves its own
slice with its own vocabulary, and nothing records what the others decided.

### 1.3 The library already disagrees with itself

Three time grammars live in the library today, written separately:

| Grammar | Where | Seconds unit | `2026-10-09t08:00z` (lowercase) | `2026-02-30T08:00Z` | `…T23:59:60Z` (leap second) |
|---|---|---|---|---|---|
| a result's instant | `coverage/period.ts` · `instantOf` | — | accepted | refused (day checked) | accepted (RFC 3339) |
| an `iso-range` argument | `tools/declare.ts` · `ISO_INSTANT` + `Date.parse` | — | refused | **accepted** (`Date.parse` rolls it to 2 March) | refused (`Date.parse` → NaN) |
| a look-back | `tools/declare.ts` · `LOOKBACK` | **no** (`[mhdw]`) | — | — | — |
| a dataset's interval (in flight) | `artifacts/timeAxis.ts` · `INTERVAL` | **yes** (`[smhdw]`) | — | — | — |

Measured on Node for this page. A tool whose argument spelling passes `declare.ts` can mint a
period `period.ts` refuses, and the reverse. This is the smallest proof of the design's first law:
two owners of one grammar drift.

### 1.4 What this page reverses

The honesty design ([../honesty/README.md](../honesty/README.md) § 3.2 (i)) said an absolute,
compound window — a date, a year, a zone, two bounds, a DST-safe conversion — "stays app code".
The owner's brief overturns that: the host's code is exactly what every other app would write
again. This page moves it into the library behind a strategy port, and keeps the part that truly
varies (reading one language's words) pluggable.

---

## 2. What other systems do

Full comparison with sources: [research.md](research.md).

| Borrow | From | Where it lands |
|---|---|---|
| Four kinds, never coerced: instant, zoned wall time, plain wall time, duration; only instants compare | TC39 Temporal, Apache Arrow, TimeML | § 3 |
| Resolution = f(text, anchor, zone, policy), all four recorded; the anchor is the **message's** time | Duckling, Rasa, TimeML | § 4, § 5 |
| The value/resolution split: a language module emits parts, one shared resolver turns them into instants | Duckling (per-language rules, shared `resolve`) | § 5.1 |
| Ambiguity returned as data, collapsed only by a declared policy; "ask" is a policy | Recognizers-Text, Temporal `reject`, dateparser `STRICT_PARSING` | § 5, § 6 |
| The policy vocabulary: date order, prefer past, required parts, zone | dateparser, chrono-node | § 11 |
| Grain, and said vs implied, per value | Duckling `grain`, chrono-node `isCertain` | § 3, § 9.5 |
| One range, many declared spellings, converted by the system | Grafana format modifiers; LangChain's failure without it | § 7 |
| Derived interval, and the clamp **reported** | Grafana, Datadog (which clamps silently) | § 7, § 8 |
| Explicit edges | Elasticsearch rounding, OpenTelemetry intervals | § 3.3 |
| A declared time column per dataset | Splunk `_time`, Vega-Lite `temporal`, OTel, Arrow | § 8 |
| IANA names, abbreviations only through a recorded map; offset **and** zone together | IANA, RFC 9557 | § 3, § 5 |

| Avoid | Seen in |
|---|---|
| A clock tool, with the model doing the arithmetic | Semantic Kernel `TimePlugin` |
| The model writing filter literals | LangChain, LlamaIndex |
| A format check taken as honesty (a valid `date-time` can be the wrong instant) | OpenAI, Anthropic, MCP |
| `values[0]` — taking the first reading | Recognizers-Text consumers, chrono-node's default |
| The browser or server zone as a silent default | Kibana (and its agent surface, kibana#290443), Grafana, Semantic Kernel |
| Silent coarsening | Datadog |
| Local-vs-UTC string parsing | Vega-Lite |

No agent framework surveyed records which reading was taken, what it was resolved against, or
whether the read matched the ask. That record is what this layer adds.

---

## 3. The canonical model — one owner

### 3.1 The folder

`src/time/` is a leaf: it imports nothing from the agent loop. `coverage/period.ts`,
`tools/declare.ts`, `artifacts/timeAxis.ts` and `evidence/` import from it; none keeps its own
grammar.

| File | Owns |
|---|---|
| `instant.ts` | the one instant parser, moved from `coverage/period.ts` · `instantOf` (exact, no `Date.parse`), with **two profiles** (§ 12.1): `lenient` — today's `instantOf` unchanged, for a period a result declares; `strict` — canonical upper-case `T`/`Z`, no leap second, day-checked, for a value the library sends to a tool. Plus `compareInstants`, `toUtc` |
| `duration.ts` | the one duration grammar `^[1-9][0-9]*[smhdw]$` with a **unit set per use** (look-back default `mhdw`, today's; axis interval `smhdw`), `durationMs`, `spellDuration` (the smallest exact spelling) — merging `declare.ts` · `LOOKBACK` and the in-flight `timeAxis.ts` · `INTERVAL` (§ 12.1) |
| `zone.ts` | IANA validation and offset arithmetic through `Intl` (no dependency); wall time → instant with Temporal's four DST words |
| `range.ts` | `TimeRange`, the per-boundary edge conversions of § 3.3, `covers`, `overlaps`, `roundOutward`, and the two range spellings, `parseRange` / `spellRange`: the ISO 8601 interval `from/to` (ask answers, § 6.1) and the joined `from..to` (a tool argument, § 7.1). No other file splits or joins a range |
| `clock.ts` | `TimeClock` (§ 4) |
| `axis.ts` | `DatasetTimeAxis` (§ 8), moved from the in-flight `artifacts/timeAxis.ts` |
| `reader.ts` | the `TimeReader` port and its result shape, `TimeParts` (§ 5.1) |
| `resolve.ts` | parts + clock + policy → candidate windows: date order, meridiem, year, parts-of-day table, abbreviation map, DST, end edge (§ 5.1). The one place zone arithmetic meets the person's words |
| `readers/english.ts` | the default strategy, a tokenizer (§ 5.3) |
| `wire.ts` | the JSON forms that cross a transport: `ToolPeriod` in `_meta.agentfootprint.period`, `ctx.time` in a call's `_meta.agentfootprint.time` (§ 7.1, § 7.5) |
| `forms.ts` | every spelling the library can derive from one resolved window (§ 9.5) |
| `present.ts` | rendering for a person, in a named zone and locale, through `Intl.DateTimeFormat` |

### 3.2 The types

```ts
/** ISO 8601 instant WITH an offset — `coverage/period.ts` · `instantOf`'s rule. */
type InstantText = string;
/** An IANA zone name, checked through Intl. Never an abbreviation. */
type ZoneName = string;
/** The one duration grammar: `^[1-9][0-9]*[smhdw]$`, units narrowed per use. A machine spelling, never a person's words. */
type DurationText = string;
type Grain = 'second' | 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year';

/**
 * The library's INTERNAL range: half-open [from, to), from < to. It is NOT the same
 * reading as `DeclaredPeriod.queried`, whose bounds are inclusive; every boundary
 * converts through § 3.3.
 */
interface TimeRange {
  readonly from: InstantText;
  readonly to: InstantText;
}

/** What was asked, before the clock is applied. */
type TimeWindow =
  | { readonly kind: 'range'; readonly range: TimeRange }
  | { readonly kind: 'lookback'; readonly duration: DurationText }; // always "until the clock's now"

/** A window read from words or answered in an ask, resolved against the clock. */
interface ResolvedWindow {
  readonly window: TimeWindow;
  readonly range: TimeRange;            // always present: a look-back resolved against the clock
  readonly zone: ZoneName;              // the zone the person meant, else the app's
  readonly grain: Grain;                // the finest part the person said
  readonly said: readonly TimePart[];   // 'year' | 'month' | 'day' | 'hour' | 'minute' | 'meridiem' | 'zone' — present in the parts of a 'rule' reader; empty for a 'model' reader (§ 5.5)
  readonly implied: readonly TimePart[]; // filled by resolve.ts: the clock, the policy, a correction
  readonly anchor: 'message' | 'previous-window' | 'none';
  readonly reader: { readonly id: string; readonly kind: 'rule' | 'model' } | 'answered' | 'control'; // 'control': a typed window set in a UI (§ 4)
  readonly notes: readonly TimeNote[];  // library-written, e.g. { kind: 'abbreviation-corrected', said: 'PST', zone: 'America/Los_Angeles', offset: '-07:00' }, { kind: 'dst-overlap', which: 'earlier' }, { kind: 'end-of-grain' }
}
```

Rules:
- **Only instants compare.** A wall time without a zone ("8 AM") stays a part of a reading until a
  zone is attached by a recorded rule. `period.ts` already refuses zone-less instants (RFC 3339
  § 4.4); every new shape inherits that.
- **The record is UTC-comparable, the reading keeps its zone.** A resolved range is stored with the
  offset the person meant (`2026-10-09T08:00:00-07:00`); the zone name travels beside it
  (RFC 9557's `[America/Los_Angeles]` in one field, not one string, so no existing reader breaks).
- **A duration is a machine spelling.** It appears in a tool's declaration, a tool's argument or a
  dataset's interval. The person's "40 minutes" is words, read only by a strategy (§ 5).

### 3.3 Edges — one row per boundary

Inside the library a range is half-open `[from, to)`. When a person says an end at a grain ("to
8:40"), the default reading runs to the end of that grain — `[08:00, 08:41)` — and records
`{ kind: 'end-of-grain' }` (Elasticsearch's `lte` rounding). A lone point is its grain ("9 AM" is
`[09:00, 10:00)`) and a day ends at the next midnight, both noted the same way. **One exception
(time follow-ups, packet "reader", 2026-09-30):** a range END said as an o'clock hour is a
boundary on the clock face, not a grain to fill — "8 AM to 9 AM" is `[08:00, 09:00)`, one hour, with
no `end-of-grain` note (`resolve.ts` · `endOf`). The bench record showed the old reading proposing
`08:00–10:00` for "8 AM to 9 AM" on every run (the truth, and the person, want 09:00), and the
minute law was only ever worked at minute grain. Whether an end was widened has ONE answer,
`resolveRecord.ts` · `widenedGrain` (the note, never `grain`): `forms.ts` spells the said end
`to − 1 grain` only then. The label asks `resolveRecord.ts` · `shownGrain` — the widened grain,
or a look-back's own grain, whose `[now − L, now + 1 ms)` ends AT now ("last 40 minutes" is
shown `8:00 – 8:40 AM`, never `8:40:00.001`). In v1 this is otherwise a fixed law,
not a switch; an `exact` reading waits for a bench that shows the need (§ 11, TQ9). A tool's declared `granularity` rounds a range outward, never inward,
and records the rounding.

The places a range crosses do **not** share that edge. Each boundary converts, and each
conversion is a function in `range.ts`, never inline:

| Boundary | Its edge today | Into it from `[from, to)` | Back into `[from, to)` |
|---|---|---|---|
| a result's `DeclaredPeriod.queried` / `held` (`coverage/period.ts` · `periodVerdict`) | **inclusive at both ends** ("bounds are inclusive": `queried.to < held.from` is `not-held`, so `to == held.from` is `partly-held`) | not converted — the tool declares its own inclusive range | `[q.from, q.to + step)`, where `step` is the tool's `granularity`, else 1 ms. **`periodVerdict` stays inclusive and byte-identical**; a time-layer check (§ 9.2) compares after this conversion and records the `step` it used |
| a tool argument (§ 7.1) | whatever the tool declares: `to.edge: 'inclusive' \| 'exclusive'` per bound, default `'inclusive'` | exclusive: `to` as is; inclusive: the last instant inside the range at the argument's precision (`to − 1 s` for an ISO value with seconds, `to − 1 min` for a minute wall time, the previous day for a `date`) | inverse of the same rule |
| a look-back argument | `[dispatchedAt − L, dispatchedAt]` as the **tool's** clock evaluates it | § 7.2, with the drift of § 7.4 | the same, recorded |
| an ask answer (`format: 'time-range'`, § 6.1) | the wire value is an ISO 8601 interval `from/to`, half-open, the library's own form (`range.ts` · `parseRange` / `spellRange`) | identity | identity |
| a label shown to the person (`present.ts`) | the **said** end: "to 8:40" displays as "08:00–08:40" | under `end-of-grain`, render `to − 1 grain`; under `exact`, render `to` | never parsed back; a label is not data |
| vizfootprint `IntervalClause` (`viz:src/data/types.ts`) | **inclusive at both ends** (SQL `BETWEEN`); its "half-open" `IntervalBounds` means one side is `null` (unbounded), not an excluded end | `[from, last instant before to at the column's precision]` | a brushed `[lo, hi]` → `[lo, hi + 1 step)`; a `null` side stays unbounded, never becomes "now" |

The typed range keeps `08:41`; no person ever reads it.

---

## 4. The run clock — a declared, recorded input

The library has no clock by law today: `coverage/period.ts` · `periodVerdict` says "no clock is read", and `tools/declare.ts` · `parsesUnderSpelling` says "no instant is compared with 'now'". A future
check, a look-back → range conversion and a relative word ("yesterday") all need one. So the clock
becomes an **input**, never a hidden read.

```ts
interface TimeClock {
  readonly now: InstantText;                    // the anchor for this turn
  readonly nowSource: 'app' | 'default';        // the app passed `now`, or the library took the turn's start
  readonly zone: ZoneName;                      // the person's zone for this run
  readonly zoneSource: 'run' | 'builder';       // the run's `time.zone`, else the `.time({ zone })` fallback
}
```

- **Declared per turn.** `agent.run({ message, time: { now, zone } })`. `now` should be the
  **message's** time (Rasa's rule), so a replay or a late resume reads "yesterday" the same way.
  When the app passes none, the library takes the turn's start once and records
  `nowSource: 'default'` — a default nobody chose, admitted like `askOrAssume`'s (TQ5).
- **The zone is per run, the builder's is a fallback.** A multi-user app serves people in many
  zones, so a zone fixed at build time would be the silent default in another form. The run's
  `time.zone` wins; `.time({ zone })` is an optional, declared fallback; with neither, `run()` is
  refused before the turn starts — never the server's zone (TQ10). `resolve.ts` uses the stamp's
  `zone` for every part the person left zone-less; a zone the person said (`zoneToken`) overrides it
  for that mention only.
- **Frozen across a pause.** The clock is a run constant written once at the turn's seed. A
  `requestInput` pause and its resume read the same clock; the host's
  `host:be-server/timeContext.ts` · `applicationClock` already does this by hand
  (`host:docs/TEMPORAL_INPUT_WORKFLOW.md`). When `resume()` is passed a different `time`, the frozen
  clock is kept — the paused turn's words were already resolved against it — and the passed value
  is recorded on the resume row as `clock-on-resume { passed, kept }`; it is not refused, because an
  app that passes the current time on every call is doing nothing wrong (TQ21).
- **Recorded once.** One `clock` stamp per turn on the ledger: `{ now, nowSource, zone, zoneSource }`.
  Every time row cites it. A reading is re-derivable only from its own row, not from the stamp and
  the message alone: the reader and the zone data can change between releases, so each
  `time-reading` row also records the reader's id **and** version and the tzdata version where the
  runtime names it (`process.versions.tz` on Node), else `'unknown'`.
- **A window set in a UI is a run input, not an answer.** `agent.run({ …, time: { window } })`
  takes a typed `TimeRange` — a brushed chart range, the dashboard's range picker — recorded with
  `source: 'control'`. It is the person's own typed value, so it counts like an answer (§ 9.5), but
  it was not given in reply to a library ask, so it is never filed as `answered`. For the fill rule
  of § 5.6 it counts as one more mention, with no quote (TQ26).
- **Two recorded wall-clock reads, never used on words.** The frozen clock resolves the person's
  words. The layer reads the wall clock at exactly two points, and records both: the turn's start
  when the app passes no `now` (`nowSource: 'default'`), and `dispatchedAt` on each call row,
  because a tool evaluates a look-back against its own clock when it runs, which after a 30-minute
  `requestInput` pause is 30 minutes later than `now`; § 7.4 says what that drift does.
- **Out of scope:** the operational clocks the library already has, which decide no time a person
  asked about: `memory/stages/filterByDecay.ts` · `now` (memory decay), `core/agent/window/strategy.ts`
  · `now` (the context window), and the artifact stores' `_now` (`artifacts/inMemoryArtifacts.ts`,
  `artifacts/gcsArtifacts.ts`).

---

## 5. The person's words — a pluggable reader

### 5.1 The port

A strategy returns **parts, never instants** — Duckling's value/resolution split. Zone and DST
arithmetic, the abbreviation map, the parts-of-day table, edge rounding and the date-order rule are
the hard, universal half; written once in `resolve.ts`, they are never copied into a language
strategy.

```ts
interface TimeReader {
  /** Recorded on every reading with the version, e.g. 'agentfootprint/english' + '1.0.0'. */
  readonly id: string;
  readonly version: string;
  /** The language it reads, e.g. 'en-US'; the default presentation locale (§ 11). */
  readonly locale: string;
  /** 'rule': deterministic over the text. 'model': an LLM or other learned reader (§ 5.5). */
  readonly kind: 'rule' | 'model';
  read(text: string, context: TimeReadContext): TimeReading | Promise<TimeReading>;
}

interface TimeReadContext {
  readonly locale: string;                 // a hint for the tokenizer; no clock, no zone, no map
}

interface TimeReading {
  readonly mentions: readonly TimeMention[];
}

interface TimeMention {
  readonly quote: string;                  // verbatim substring of the text — the library checks it
  readonly parses: readonly TimeParts[];   // usually one; more only when the TOKENS split two ways
  readonly problem?: 'unreadable';
}

/** Zone-less parts, in the order the text wrote them. Every field present was said. */
interface TimeParts {
  readonly date?:
    | { readonly kind: 'numeric'; readonly fields: readonly number[]; readonly yearDigits?: 2 | 4 } // '10/09/26' — order NOT decided
    | { readonly kind: 'fixed'; readonly year?: number; readonly month: number; readonly day: number }; // ISO or a named month: the text fixes the order
  readonly wall?: { readonly h: number; readonly m?: number; readonly s?: number; readonly meridiem?: 'am' | 'pm'; readonly clock?: '24h' }; // clock: the FORM is a 24-hour clock (ISO) — never also pm
  readonly zoneToken?: string;             // as written: 'PST', '-07:00', 'America/Los_Angeles' — resolve.ts maps it
  readonly relative?:
    | { readonly unit: 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year'; readonly offset: number } // 'yesterday' = { day, -1 }
    | { readonly unit: 'second' | 'minute' | 'hour' | 'day' | 'week'; readonly count: number };      // 'last 40 minutes' = { minute, 40 }
  readonly partOfDay?: string;             // 'morning' — a KEY into the policy's table, never hours
  readonly anchor?: 'previous';            // 'the hour before that' — resolved from the recorded previous window only
  readonly rangeOf?: readonly [TimeParts, TimeParts]; // '8 AM to 8:40 AM'
}

/** Produced by resolve.ts, never by a strategy. */
interface TimeCandidate extends ResolvedWindow {
  /** Which reading of the PARTS produced this candidate, so a POLICY can choose among them. */
  readonly reading: Readonly<{
    dateOrder?: 'MDY' | 'DMY' | 'YMD';
    meridiem?: 'am' | 'pm';
    year?: 'said' | 'current' | 'previous';
  }>;
}
```

The split is the design:
- **A strategy tokenizes.** It returns the parts it sees and the verbatim quote. It never
  resolves an instant, never applies a date order, never maps an abbreviation, never refuses a
  future date. A Spanish strategy is a tokenizer plus a word table; chrono-node's `isCertain` maps
  straight onto "which parts are present" if an adapter is ever wanted (TQ3).
- **`resolve.ts` resolves**, the same way for every strategy: parts + clock + policy → every
  candidate (three date orders for a numeric date, am and pm for a bare `8:40`, both instants of a
  DST overlap with a `dst-overlap` note), each checked with `time/` (instants with offsets,
  IANA zones, `from < to`).
- **The policy decides** (§ 11): in v1, date order and year; DST, the end edge and the rest are
  fixed laws until a bench shows they need a switch. What the policy cannot settle becomes one typed
  ask (§ 6). Whether a future (or past) reading can be read at all is not policy: it is a fact about
  the tool, its declared `direction` (§ 7.1), checked when a call is about to use the window.

This keeps configuration uniform: an app that swaps the English strategy for a Spanish one keeps
the same `dateOrder: 'ask'`, the same tool facts, the same record.

### 5.2 When it runs

Once per turn, at the seed, and only when the app armed a reader (`.time({ reader })`; there is no
default reader, so without one there are no `time-reading` rows and no word-driven asks, § 11). It
reads only the messages `lib/saidByPerson.ts` · `saidByPerson` accepts — the one gate for which
`role: 'user'` turn a person wrote, because the library itself writes seven kinds of `role: 'user'`
message nobody said. Never tool results or model text (the honesty law: library-authored and
model-authored text never ground a value). The reading is a
run constant beside the clock, recorded as one `time-reading` row per mention. A resume and a
replay read that row; the reader never runs twice for one message, so a model-backed reader cannot
answer differently the second time. It is **used lazily**: nothing is asked until a tool that declares a
period is about to be called, so a turn that never reads time never asks (the needless-ask metric,
[../honesty/inputs.md](../honesty/inputs.md)).

### 5.3 The careful default

`readers/english.ts` ships in the library, with no dependency, `kind: 'rule'`. It tokenizes a
small, closed set and says "unreadable" for the rest, rather than guessing. The right-hand column
is what `resolve.ts` then makes of those parts, not the strategy. v1 reads only the rows marked v1;
the others wait until a bench shows people need them:

| Reads | Example | Parts it returns | What `resolve.ts` makes of them | v1 |
|---|---|---|---|---|
| ISO dates and instants | `2026-10-09`, `2026-10-09T08:00-07:00` | `date: fixed`, `wall`, `zoneToken` | one candidate | v1 |
| numeric dates | `10/09/26` | `date: numeric [10, 9, 26]` | up to three (MDY, DMY, YMD), each tagged | v1 |
| clock times, with or without a meridiem | `8 AM`, `8:40`, `20:40` | `wall` | `8:40` alone → am and pm when no other part settles it | v1 |
| a range between two of the above | `8 AM to 8:40 AM`, `08:00–08:40` | `rangeOf` | one per combination of the sides' candidates | v1 |
| a zone | IANA (`America/Los_Angeles`), a numeric offset — after a time, a date or a day word | `zoneToken`, as written | directly | v1 |
| a place named with `time` | `yesterday London time`, `8 AM New York time` | `zoneToken: 'London time'`, as written | the ONE zone the tz database names for the place (`zone.ts` · `zoneOfPlace`, noted `zone-read`); none or several (`India time`, `Pacific time`) → the zone is asked | v1 (reader follow-up) |
| a zone abbreviation | `PST` | `zoneToken: 'PST'` | **only through the app's map** (`policy.abbreviations`, none ships): compare both complete interval boundaries for the regional and literal readings, offering distinct intervals in ONE confirmation; an unknown civil zone is asked. For an elapsed span, the endpoints are already known: keep the mapped display zone, or quote an unmapped label beside UTC as not converted (§ 6.4) | tokenized; mapped only by the app's policy |
| day words | today, yesterday, tomorrow | `relative: { day, offset }` | anchored on the clock, in the person's zone | v1 |
| relative spans | last 40 minutes, past 2 hours, the last hour, `last 24h`, `past 6h` | `relative: { unit, count }` | a look-back (§ 3.2) | v1 — proposed and confirmed like every reading (TQ29); the compact units (`m`, `h`, `d`, `w`) since packet "gaps" |
| a named-month date | `11 September`, `Sept 29`, `September 29, 2026` | `date: fixed` — `year` only when written | the year from the policy (`year`), as for `10/9` | v1 since packet "gaps" (the host's field phrasings use them); a month named alone stays unreadable |
| night words | tonight, overnight | `relative` + `partOfDay` | a span that crosses midnight | later |
| parts of a day | morning, afternoon, evening | `partOfDay: 'morning'` | the policy's table (`morning` = `[06:00, 12:00)`), noted as `{ kind: 'part-of-day', table: 'default' }` | later |
| calendar spans | last week | `relative: { week, offset: -1 }` | a calendar range, which needs a week-start rule | later |

Words for the person's language live as data beside `src/locales/` (a catalog of words, no code),
so a second language is a table plus, at most, a strategy for its grammar.

### 5.4 The host's parser as the reference strategy, and the Q39 ruling

The host's `timeContext.ts` readers become a `TimeReader` in the host (`readClockRanges`,
`readFullRanges`, `numericReadings`), cut down to their tokenizing half, minus everything the
library now owns: the clock, zone and DST arithmetic, the abbreviation table (`zoneAbbreviation`
becomes data in the policy's map), the policy, the ask, the future check, the capability probe. It is the reference strategy
the default is tested against: the host's field cases become the default's test table.

**Q39** ([../honesty/decisions.md](../honesty/decisions.md)) kept `narrower-than-asked` out of v1
because it "would bend 'never parses 2h'". That law protected one thing: the library must not
read a person's phrase as if it were a machine format. This page splits it (TQ1):

| Law | Covers | Read by |
|---|---|---|
| **T-words.** The library never reads the person's words except through an armed `TimeReader`, and never picks among its readings except by a declared policy or an ask. | "last 2 hours", "10/09/26", "yesterday morning" | a strategy the app arms |
| **T-spellings.** The library reads and writes **author-declared machine spellings** through one grammar in `time/duration.ts`. | a tool's `-40m` argument, a declaration's `retention: '30d'`, a dataset's `interval: '5m'` | the library |

Under that split, the conversion of § 7.2 may turn a range into a look-back, and
`period-differs-from-asked` becomes possible (§ 9.2).

### 5.5 A model-backed reader is never the person's words

A reader declares `kind`. The library's checks on a reading — the quote is a substring, the parts
are well formed, the resolved instants are valid — check shape, not meaning: a model that reads
"yesterday" as the wrong day passes all of them. So:

- A `kind: 'model'` reading is never `said`. Its candidates carry `said: []`, and its window reaches
  a tool only after the person confirms it through the time ask (§ 6), where it becomes
  `answered`. Unconfirmed, a call may still run on it, filed as `derived-from-reading`, and claims
  about the window fold to "not sure" (§ 9.5).
- Resume and replay use the recorded reading (§ 5.2); the reader never runs again.
- A `kind: 'rule'` reader's parts are `said`, because the same text always yields the same parts
  and the table test (T6b) pins which.

### 5.6 Several mentions, and turns with none

A message can hold several mentions ("compare this morning with yesterday morning"), and a turn can
need several windows. There is no "the" window of a turn:

- **Fill only when exactly one mention resolves.** Then the library fills a period the model left
  out (§ 7.3). A window set in a UI (`time.window`, § 4) counts as one mention with no quote.
- **Otherwise the model binds a call to a mention** through the declared-source quote that already
  exists (`arguments/sources.ts` · `readSources`, `_findings.from`: `{ argument, source: 'user',
  quote }`). The library matches the quote to a recorded mention's quote and checks that the
  argument, converted back through § 3.3, equals that mention's resolved range. A match files the
  row as `said` (or `answered`); anything else is `model-chosen` (§ 7.3). Without declared
  sources, the library still compares the value with every mention's range and records which one
  it equals, if any.
- **A turn with no time words** inherits the previous turn's window only through a recorded row:
  the library fills from the last recorded resolved window and writes a `time-carried { fromTurn }`
  row, which the limits line names ("window carried from the previous question"). In v1 this is a
  fixed law; a `carry: 'off'` switch, falling back to the tool's own `askOrAssume` rule, waits for a
  need (§ 11). Never silently (TQ17).

---

## 6. One time ask

Today's ask cannot hold a window: `tools/inputRequest.ts` · `InputField.type` is `string | number
| boolean`, so every app re-checks shape, order, zone and future-ness itself.

### 6.1 The field

```ts
interface InputField {
  // …unchanged…
  /** New. A time field: the library validates the answer before the app sees it.
   *  Refused at definition unless `type: 'string'`. */
  readonly format?: 'instant' | 'time-range' | 'zone';
}
```

- The value stays a **string** on the wire, so every surface that renders an ask today still works:
  a `time-range` answer is an ISO 8601 interval `from/to` of instants with offsets; a `zone` answer
  an IANA name.
- **Choices** are the candidates the policy could not settle, as `enum` values, each with a label
  rendered by `time/present.ts` in the person's zone with the end they said ("Fri 9 Oct
  2026, 08:00–08:40 PDT"; the value behind it keeps `08:41`, § 3.3). Free entry stays open unless
  the app says `strict`.
- A choice drawn from a `kind: 'model'` reading is labelled as the library's reading ("I read
  'yesterday' as Mon 28 Sep — is that right?"), because the person is confirming it, not choosing
  among their own words (§ 5.5).
- Over MCP, a `time-range` field maps to two `date-time` elicitation fields (the MCP elicitation
  schema has `date-time`, not ranges).

### 6.2 Re-validation, refusal and repeat

An answer goes through the same checks as a reading: instants with offsets, `from < to`, and the
chosen tool's facts — its `direction`, its `retention` (refused only when the whole range is older)
and its `maxRange` (§ 7.1). The tool facts join this re-validation in step T5a, when they land; T4
checks shape, order and zone. A failing answer is re-asked with the 9.127.0
shapes — `refused: { answer, reason }` and the runtime's `repeat: { count }`.

One refinement to 9.127.0: `InputRefusal.reason` is "the app's words; the library never writes
one". Here the library validates, so it needs a reason. **Recommended (TQ7):** the reason is a
sentence from a catalog in `src/locales/` (human-facing text, which that folder already holds), the
app may override every key, and only checks the app armed can produce one.

### 6.3 What is asked, and when

| Situation | Ask |
|---|---|
| `10/09/26` under `dateOrder: 'ask'` | "Which date did you mean?" — the readings as choices |
| a date without a year under `year: 'ask'` | the year's readings as choices |
| every reading outside the tool's `direction` (a future window for a `past` tool) | nothing is asked; the call is refused with the reason ("that window has not happened yet") |
| some readings inside the tool's `direction`, some outside | the ones inside as choices |
| every reading one no form of the tool can read, even wider (a look-back tool and a window still running, or a covering look-back over `maxRange`) | nothing is asked; the call is refused, `no-form-holds` (time follow-ups, packet "lookback") |
| some readings the tool can read, some not (`10/08/26` to a look-back tool with `maxRange: '7d'`: 8 Oct in reach, 10 Aug and 2010 not) | the readable ones as choices |
| a start and an end asked separately (`From when?`, `Until when?`) that together break the tool's `direction`, `retention` or `maxRange` | asked again naming the fact, bounded, then the call is refused — with the reader or without |
| a wall time in a DST gap or overlap (a fixed v1 law: Temporal's `reject`) | the two instants as choices (Temporal's `earlier` and `later`) |
| an unknown zone whose interpretation can change the interval, including a civil date with an unmapped abbreviation | the zone, `format: 'zone'` |
| a mapped abbreviation whose regional and literal readings give different complete intervals | both intervals as choices in the existing confirmation; compare both ends, not the current offset alone |
| an elapsed span with a said zone, including one absent from the caller's map or not representable by the display carrier | no extra zone question: retain the elapsed endpoints; show the mapped zone or UTC with the exact said label and an explicit not-converted notice; the existing meaning confirmation remains |
| a tool needs a period and the person wrote a time the library holds no reading of (words the reader could not read; a zone still to name) | the window, asked — the zone first, else "Which time did you mean by …?" with nothing pre-filled (`format: 'time-range'`), whatever the tool's own rule says: its default never stands in for words the person wrote (packet "gaps") |
| a tool needs a period and the person said none | the carried window first (§ 5.6); else the tool's own `askOrAssume` rule, unchanged; its choices may now be ranges |
| the only reading came from a `kind: 'model'` reader and a tool needs it | the reading as one choice to confirm (§ 5.5) |

One ask per batch, before anything dispatches — the inputs layer's rule
([../honesty/README.md](../honesty/README.md) § 3.2 (e)). An answer is recorded as `answered`; the
evidence gate counts it as the person's words (§ 9.5).

---

### 6.4 Unreleased reply correction and stated zones

The existing `time-range` field retains its ID, strict format, ISO interval enum
and labels. A new optional free-text sibling carries a correction; the range
field becomes optional only when that sibling is present. Fill exactly one.
There is no action field or opaque choice ID. A range answer is judged by the
same strict validator. Correction text may name one zone, replacement time words
or a full strict interval. Both/neither, unreadable text (including “no”),
negation and conflicting readings stay pending with a fixed reason and examples;
they are not treated as malformed ISO ranges or passed to a model classifier.

`time/reply.ts` is one facade over plain decode, classify, resolve and project
units. The existing resumed ask calls it and owns the native interrupt, request
binding and tool gates. This fix does not mount a chart, move a pause or run a
disconnected executor. Decisions carry a bounded rule label into the existing
time record. A correction row is ephemeral working data under the existing ask
privacy carrier: replacement words keep their actual checked quote, never a
fabricated old quote. No new durable raw-correction mirror or raw text in rule
metadata is added. Meaning acceptance still cannot overwrite already supplied
partial call endpoints (#266).

**Always confirm remains.** `timeReadingRows` continues to use `confirm: true`.
Corrected time words and zones are proposals until the person confirms them.
Only a redundant *zone* question goes away when it cannot change instants.
An elapsed interval keeps the saved “now” and its endpoints, regardless of how
long the answer took. An unknown label such as unmapped `EST` is not Eastern by
guess: display UTC, quote the label and say it was not converted. Calendar
windows still resolve under the stated zone; at the autumn transition, one
reading of “yesterday” can span 25 hours and the literal-offset reading 24, so
both interval boundaries must be compared before collapsing readings.

The additive minor intent is an ordinary changes fragment, not a package-version
edit. Acceptance requires the old range-field bytes to match except `required`,
and a real native pause written by published 14.1.1 to resume with its old
meaning. The existing 12.3.0 fixture is preserved and is not relabelled as that
proof. The new optional data stays bound to its saved request; strict generic
range validation, native cancellation and existing source/privacy gates remain.
Hosts may ignore the sibling and keep their old range UI. Rendering a correction
box is a follow-up after the library ships, subject to each host's own dependency
and review gates.

## 7. Tool time capabilities and conversion

### 7.1 The declaration

`ToolPeriod` (owned by `tools/declare.ts`) grows additively. Today it is `{ argument,
spelling? }`, one argument in one of three single-argument spellings. Real tools spell a period in
many more shapes: two arguments (`start_time` / `end_time`), epoch milliseconds or seconds
(Grafana's default, [research.md](research.md)), a date only (`date: '2026-10-09'`), a nested
`{ from, to }` object. So the declaration maps **one `TimeRange` onto 1..n arguments**:

```ts
interface ToolPeriod {
  // ── today's single-argument form, unchanged, now SUGAR over `forms` ──
  readonly argument?: string;
  readonly spelling?: PeriodSpelling;               // 'lookback' | 'signed-lookback' | 'iso-range'
  readonly accepts?: readonly PeriodSpelling[];     // new: every single-argument spelling it takes
  readonly zoneArgument?: string;                   // new: with 'wall-range' only
  // ── the general form ──
  readonly forms?: readonly PeriodForm[];           // new: every shape the tool accepts, in preference order
  readonly wallZone?: 'app';                        // new: a 'wall'/'day' form with no zone argument reads in the app's .time() zone
  // ── facts about the source — never policy ──
  readonly direction?: 'past' | 'future' | 'any';   // which side of now the source can hold; absent: not checked
  readonly retention?: DurationText;                // the oldest data the source keeps
  readonly maxRange?: DurationText;                 // the widest window the tool accepts
  readonly granularity?: DurationText;              // the source's smallest step
  readonly filtersToAsked?: boolean;                // the tool reads `ctx.time.asked` and drops rows outside it
}
type PeriodSpelling = 'lookback' | 'signed-lookback' | 'iso-range' | 'wall-range'; // 'wall-range' new

type BoundAs = 'iso' | 'epoch-ms' | 'epoch-s' | 'date' | 'wall';
interface Bound { readonly argument: string; readonly as: BoundAs; readonly edge?: 'inclusive' | 'exclusive' } // required on a `to` bound (TQ18)

type PeriodForm =
  | { readonly kind: 'bounds'; readonly from: Bound; readonly to: Bound; readonly zone?: { readonly argument: string } }  // start_time / end_time
  | { readonly kind: 'joined'; readonly argument: string; readonly as: BoundAs; readonly joiner: '..' | '/'; readonly edge?: 'inclusive' | 'exclusive'; readonly zone?: { readonly argument: string } }
  | { readonly kind: 'object'; readonly argument: string; readonly keys: { readonly from: string; readonly to: string }; readonly as: BoundAs; readonly edge: 'inclusive' | 'exclusive'; readonly zone?: { readonly argument: string } }
  | { readonly kind: 'day'; readonly argument: string; readonly zone?: { readonly argument: string } } // date only: one calendar day
  | { readonly kind: 'lookback'; readonly argument: string; readonly signed: boolean; readonly units?: string }; // units ⊆ 'smhdw', default 'mhdw'
```

The sugar, exactly:

| Sugar | Means |
|---|---|
| `{ argument: 'window', spelling: 'lookback' }` | `forms: [{ kind: 'lookback', argument: 'window', signed: false }]` |
| `spelling: 'signed-lookback'` | the same with `signed: true` |
| `spelling: 'iso-range'` | `{ kind: 'joined', argument, as: 'iso', joiner: '..', edge: 'inclusive' }` — today's `declare.ts` split on `..` |
| `'wall-range'` + `zoneArgument: 'timezone'` | `{ kind: 'joined', argument, as: 'wall', joiner: '..', edge: 'inclusive', zone: { argument: 'timezone' } }` |
| `accepts: [a, b]` | `forms: [sugar(a), sugar(b)]` |

Rules, checked at definition, at dispatch and at MCP ingest, refused and never repaired (the
`assertAskOrAssume` precedent):
- `argument`/`spelling`/`accepts` **or** `forms`, never both.
- Every argument a form names exists in the input schema and carries an `askOrAssume` rule (today's
  law, extended to each argument). `as: 'epoch-ms' | 'epoch-s'` requires a `number`/`integer`
  property; every other `as` a `string`.
- A `wall` bound or a `day` form without a `zone` argument is refused, unless the app's `.time()`
  zone is declared as the tool's zone by `period.wallZone: 'app'` (explicit, never implied).
- `units` is a subset of `smhdw`; absent, today's `mhdw` (§ 12.1).
- Any form may carry its own `maxRange` (a duration in `smhdw`) — the widest window THAT form
  reads at once — and it overrides the period's `maxRange` for that form only (time follow-ups,
  packet "gaps": a tool caps its bounds at a day while its look-back reads any length). One owner
  reads it, `periodForm.ts` · `formMaxRange`; before a form is chosen the tool is held to the
  widest any form reads (`toolFacts`), once a window was sent in one form, to that form's
  (`formFacts`).

**The wire form.** Host tools are often served over MCP from another language, so the declaration
must travel as JSON: `_meta.agentfootprint.period` carries the same object, field for field, read by
`mcp/toolExtras.ts` · `readToolExtras` and judged against the listed tool's own `inputSchema`
like every other rule there. A two-argument Python tool declares:

```json
"_meta": { "agentfootprint": { "period": {
  "forms": [ { "kind": "bounds",
               "from": { "argument": "start_time", "as": "epoch-ms" },
               "to":   { "argument": "end_time",   "as": "epoch-ms", "edge": "exclusive" } } ],
  "retention": "30d" } } }
```

The capability is **declared**, never probed. The host's `windowCapability` reads a schema's
`pattern` by testing sample strings; that goes away.

### 7.2 The conversion

The library converts one resolved range (§ 5.6 says which) into the first form the tool accepts
that is exact, else the first that is not, at the inputs layer, before dispatch. The edges follow
§ 3.3; the clock is the turn's clock, and a look-back also meets the dispatch clock (§ 7.4).

| Asked | Tool form | Library sends | Exact? | Recorded |
|---|---|---|---|---|
| a look-back | `lookback` | the same, sign added or removed | yes, when the drift is within `granularity` (§ 7.4) | `converted` |
| a look-back | `bounds` / `joined` / `object`, any `as` | `[now − L, now)` in that `as`, edges per § 3.3 | yes | `converted` |
| a range | `bounds` / `joined` / `object`, `as: 'iso' \| 'epoch-ms' \| 'epoch-s'` | the range, edges per § 3.3 | yes (epoch-s rounds outward to whole seconds: `rounded`) | `converted` |
| a range | `as: 'wall'` + zone | wall times in the tool's zone; a DST gap is refused | yes | `converted` |
| a range inside one day | `day` | that day | **no — wider** unless the range is the whole day | `period-differs-from-asked { extra }` |
| a range across days | `day` only | nothing | — | refused before dispatch: one call per day is the model's choice, not the library's |
| a range ending at now (within `granularity`) | `lookback` | the smallest exact spelling that covers `from`, in the declared `units` | rounding only | `converted`, `rounded` |
| a range ending before now | `lookback` | the covering look-back from now (the v1 law; an app `widen: 'refuse'` waits for a need, § 11) | **no — wider** | `period-differs-from-asked { extra }`, with both ranges; with `filtersToAsked: true`, `converted, trimmed by the tool` — the result's declared `queried` still decides (TQ8) |
| a range outside the tool's `direction` | any | nothing | — | refused before dispatch: `time-future` (or `time-past`) |
| a range **wholly** older than `retention` | any | nothing | — | refused before dispatch: `period-beyond-retention` |
| a range **partly** older than `retention` | any | the range, as asked | yes | `converted`, `partly-beyond-retention`; the result's `held` decides `partly-held` |
| a range wider than `maxRange` | any | nothing | — | refused before dispatch, the reason naming `maxRange`; splitting it into several calls is the model's choice, as for a `day`-only tool (TQ22) |
| a range of the person's no form holds, even wider — a window still running to a `lookback`-only tool, a covering look-back longer than `maxRange` | `lookback` / `day` | nothing — never the tool's own default | — | refused before dispatch: `no-form-holds` (time follow-ups, packet "lookback"; it used to fall back to the tool's rule, so an assumed `1h` read a time nobody asked about) |

The wider row is the honest version of the host's `coveringLookback`: the read covers more than
was asked, the record says so, and the answer's limits block says so in words (§ 10.2). Whether the
standing reads "not sure" is TQ8. Whether to widen at all is the app's choice, not the tool's: a
tool declares only facts — here, whether it trims its rows to the asked range.

### 7.3 Who writes the argument

Two laws of the honesty design hold: the library acts only on declarations, and it never writes
over a value the model chose — `tools/tools.ts` · `Tool.askOrAssume`: "A present value runs as
sent, filed as the model's own."

- The model **left the period out** and exactly one mention resolved (§ 5.6) → the library fills
  it from that window, converted to the tool's form, as the `assume` precedent fills a default. The
  row's source is `said` (a `rule` reader), `answered` (the ask), `control` (a window set in a UI,
  § 4), `carried` (§ 5.6) or `derived-from-reading` (an unconfirmed `model` reader, § 5.5).
- The model **gave a window equal to a mention's** in any accepted form, after the § 3.3
  conversion → the row cites that mention, with the same source.
- The model **gave a different window** → under the v1 law (record), **the call runs as sent**. The row says `model-chosen, differs from the person's window` and carries
  both ranges; claims about the person's window fold to "not sure" through
  `period-differs-from-asked`. A drill-down ("now just 9–10"), a comparison ("vs yesterday
  morning") and a baseline call are normal agent work and pass untouched. Under a later opt-in,
  `mismatch: 'refuse'`, the call is refused before dispatch with a past-tense correction naming the
  form the person's window takes for this tool ("The person asked for 08:00–08:40 PDT on 9 Oct;
  for this tool that is `window: '2026-10-09T08:00..2026-10-09T08:40', timezone:
  'America/Los_Angeles'`.") (TQ6).

### 7.4 The clock at dispatch

The turn's clock is frozen at the message (§ 4); a look-back is evaluated by the **tool**, against
its own clock, at dispatch. After a pause the two differ. Each call row records `dispatchedAt`
(§ 4), and the library compares `drift = dispatchedAt − now`:

| Drift | Tool has an absolute form | Library sends | Recorded |
|---|---|---|---|
| ≤ `granularity` (1 minute when none is declared) | — | the look-back | `converted` |
| larger | yes | the asked range in the absolute form | `converted`, `drift` |
| larger | no | the look-back | `period-shifted { by }`; the result check reads `period-differs-from-asked { missing, extra }` |

### 7.5 What the tool receives

The tool also receives the asked range, so it can declare the `period.queried` its read covered
without parsing its own argument: `ctx.time = { asked: { from, to, edge: 'exclusive' }, zone,
now, dispatchedAt }`. In process it is a field on the execution context. It must also cross the
wire, because host tools run in another process: over MCP it travels in the `tools/call`
request's `_meta.agentfootprint.time`, the same JSON; a ToolProvider for another transport passes
the same object in its own metadata slot, and a transport with none sends nothing — the tool then
declares its period from its own arguments, today's path. The shape is versioned in `wire.ts`.

---

## 8. Results and datasets — one type family

Two declarations answer two questions, and share every rule in `time/`:

| Declaration | Question | Home | Status |
|---|---|---|---|
| `DeclaredPeriod { queried, held \| 'unknown', readAt? }` | what did this **read** cover? | `coverage/period.ts` (rules move to `time/instant.ts`) | shipped (step 7b); the host mints none yet |
| `DatasetTimeAxis { column, unit, zone?, interval?, aggregate? }` | which **column** is time, in what clock, at what grain? | `time/axis.ts` (moved from `artifacts/timeAxis.ts`, T2) | shipped; `normaliseInstants` with T2 |

- **One grammar.** `interval` uses `time/duration.ts`; `zone` uses `time/zone.ts`. The
  in-flight branch's private `INTERVAL` regex goes away.
- **They travel together.** A dataset minted from a call carries both: `ArtifactMeta.timeAxis` (in
  flight) and the call's period. For a dataset minted from **exactly one** call, a chart's time
  domain is that call's `period.queried` — what was asked — not the rows' min and max, so a stretch
  the store does not hold shows as a gap instead of a squeezed axis. A derived or multi-call dataset
  has no one asked period: its domain is the rows' extent, labelled "range of the rows".
- **The axis is normalised before anyone compares.** `time/axis.ts` · `normaliseInstants`
  turns a dataset's time column into UTC `Z` instants at one precision (epoch seconds and
  milliseconds included), so a lexicographic compare downstream is chronological. This is the
  guarantee vizfootprint's date law assumes and nothing supplies today (§ 10.4). It is a
  **read-side view**: the stored rows and their bytes are unchanged, and every reader that compares
  asks for the view.
- **A naive value is never read as UTC — checked on the values, in T2.** The in-flight declaration
  check cannot catch it: `artifacts/timeAxis.ts` · `timeAxisIssues` judges the declaration's shape
  (keys, a valid IANA zone, no zone on an epoch unit) and never looks at a value, and
  `DatasetTimeAxis.zone`'s own comment reads an `iso` axis with no `zone` as "the ISO strings carry
  their own offset (or are UTC)" — the silent-UTC default the research warns against. So T2 adds a
  value check to `normaliseInstants`: under an `iso` axis with no declared `zone`, a value without an
  offset is **flagged** — counted, and the axis reads `{ status: 'naive-values', count }` — or, under
  the app's choice, **refused**; it is never read as UTC. The panel draws a flagged series labelled
  "clock unknown", and no check compares or joins it with another source (§ 9.6). T2 changes the
  in-flight comment and rule before that branch lands.
- **Wall-clock values need a fall-back rule.** Under a declared `zone`, values are wall times, and
  in the hour the clocks go back one wall time names two instants (two `01:30` rows). Read in the
  rows' order, the values before the wall clock steps back inside the overlap take the earlier
  offset and those after it the later, noted `{ kind: 'dst-overlap', resolvedBy: 'row-order' }`.
  When the order cannot tell (a single `01:30`, or rows not in time order), the value is counted as
  `dst-ambiguous` and handled like a naive value, never picked silently. A wall time inside the
  spring-forward gap names no instant and is counted as `dst-gap`.
- **Optional later:** `temporality: 'delta' | 'cumulative' | 'gauge'` (OpenTelemetry), so no chart
  sums a running total (TQ15).

---

## 9. The checks that fall out

Each check reads declarations and the clock stamp; none reads words.

| # | Check | Reads | Resolve | Row / reason |
|---|---|---|---|---|
| 9.1 | **Outside the tool's direction** | resolved range, clock, the tool's declared `direction` | refuse, or ask with the readings inside it (§ 6.3); for a `past` tool, a range ending after now is read to now and noted. A tool with no `direction` is not checked | `time-future` / `time-past`; `partly-future` |
| 9.2 | **Differs from asked** — one check for narrower, wider and shifted | the asked range vs what was read: the conversion row (§ 7.2), the dispatch drift (§ 7.4), the result's `period.queried` converted per § 3.3 | flag | `period-differs-from-asked { missing, extra }`: `missing` = asked but not read (narrower, or the front of a shifted window), `extra` = read but not asked (wider, or its tail). `missing` non-empty → "not sure" (reopens Q39, TQ1); `extra` alone → TQ8 |
| 9.3 | **Model-chosen window** | the argument row (§ 7.3) | flag | `model-chosen, differs from the person's window` → claims about the person's window "not sure" |
| 9.4 | **Retention** | the tool's `retention`, the clock | refuse before dispatch only when the whole range is older; a partial overlap dispatches, and the result's `held` decides `partly-held` | `period-beyond-retention`; `partly-beyond-retention` |
| 9.5 | **Evidence lineage for the person's time values** | the resolved window, `time/forms.ts` | two lineages | `said` parts at grain (`8:00`, `08:40`, `10/09` when said) trace to the person; implied, corrected and policy parts (`2026` implied, `PDT` for a said `PST`, `-07:00`, `08:41`) trace as `derived-from-reading` → at most "not sure" |
| 9.6 | **Clocks differ across sources** | the declared `DatasetTimeAxis.zone` of wall-clock sources in one answer — not period offsets, where `Z` and `-07:00` are two correct spellings of one instant | a label only; every comparison is done on UTC instants | `clocks-differ { tools, zones }`; the limits block names each wall-clock source's zone |

Two checks from the first draft are gone. **Clock skew** compared a result's `readAt` with the
frozen message-time `now`, so it measured latency or the length of a pause, not a skew; it is cut.
**Correlation claims** ("A happened before B") wait for committed claim rows (the Q46 precedent)
and are not in the plan.

**9.5 in detail.** The in-flight gate fix keeps a table of clock spellings private to `evidence/`.
Here the gate asks one function, `forms.ts` · `timeFormsOf(window)`, which returns two lists from
a **recorded** reading:

- **`said`** — spellings of the parts the person said, at the grain they said them, from a
  `rule` reader, an ask answer or a `control` window (§ 4). "8 AM" said at grain hour matches `8:00` and `08:00` because both
  are the same instant at that grain — equality, not a new fact (Duckling's grain). These count as
  the person's words.
- **`derived`** — everything the library itself produced: an implied year, a corrected abbreviation
  (`PDT` when the person said `PST`), offsets, the end-of-grain `08:41`, the presentation line,
  the served sentence (TQ13), and every part of a `model` reading. These get the lineage kind
  `derived-from-reading`, which the fold treats like `argument-assumed` (`assessment/types.ts`):
  it can support "not sure", never "known".

Library text is never evidence: without the second list, the model echoing the served sentence
(library text) back into its answer would pass the gate. A time value no reading produced still
fails. The gate is not loosened; it gains a lineage it can tell apart.

---

## 10. How it serves the consumers

### 10.1 Tool arguments

The resolved window reaches every tool that declares a period, in the tool's own spelling (§ 7).
The model never does date arithmetic and never writes a filter literal. The tool gets
`ctx.time.asked` as instants.

### 10.2 The answer's limits and reports

Under `.limitsTravelWithTheAnswer()`, `coverage/period.ts` · `periodLine` prints raw ISO instants
today, although [../honesty/results.md](../honesty/results.md) § 3.5 promised words. With `.time()`
armed, the line is rendered by `present.ts` in the presentation zone, with the zone named and the
raw instants kept in the typed `answerCoverage`:

```
Period (client_activity): Fri 9 Oct 2026, 08:00–08:40 PDT (UTC−7) — read 05:20–08:40, wider than asked
Period (packet_records):  Fri 9 Oct 2026, 08:00–08:40 PDT (UTC−7) — covered
Clocks: packet_records' rows are wall times in America/Los_Angeles (declared) — compared as instants
```

Every end shown is the end as said (§ 3.3); the typed `answerCoverage` keeps `08:41` exclusive.

Not armed: byte-identical to today. A report built from the record (the `/observe` answer account)
uses the same renderer.

### 10.3 The host's side panel

| Rule | Replaces |
|---|---|
| A dataset with a declared axis is **always** drawn as a time series; a malformed declaration draws nothing and says why | `autoSpec.ts` · `TIMESTAMP_FIELD` / `DATE_SHAPED` guesses (kept only as a fallback that labels itself "time column guessed") |
| For a dataset from exactly one call, the x domain is that call's `period.queried` and unheld stretches are gaps; for a derived or multi-call dataset, the rows' extent, labelled so (§ 8) | min/max of the rows, unlabelled |
| Panels from one turn share one time axis, keyed by the turn's resolved window | one axis per chart |
| Brush bounds render in the presentation zone | `chartSelection.ts` · `formatBound` (UTC only) |
| **Time range as a control**: a brushed range is sent with the next turn as the run input `time.window` (§ 4), recorded with `source: 'control'` — not `answered`, because nothing asked for it — and never as words the reader must re-parse. The metrics dashboard's range picker and the chat use the same input: one piece serves panel, dashboard and chat | re-typing the window in the chat |

The in-flight host branch (`feat/declared-time-axis`) already honours `readTimeAxis(meta)`; the
remaining rows are host work after steps T2 and T3.

### 10.4 vizfootprint — the contract only

No vizfootprint code change is proposed here; the owner decides when, after its refactor. The
contract is what vizfootprint would read, and it maps onto shapes vizfootprint already has:

| Library declaration | vizfootprint shape it would fill |
|---|---|
| `DatasetTimeAxis.column` | a declared `ColumnType 'date'` (`viz:src/data/types.ts`; `viz:src/def/builtinAnalyses.ts` · `DECLARABLE_TYPES`) |
| `interval` + `aggregate` | today only a caption: vizfootprint's `SeriesGrain { bucket, reducer }` (`viz:src/def/types.ts`) is "never parsed (R12)". Whether vizfootprint ever computes on a declared grain is **a future vizfootprint decision**, not part of this contract |
| the bucketing zone | a gap to name: `viz:src/data/bins.ts` puts day edges at UTC midnight, which is wrong for a person's day in UTC−7. A calendar bucket needs a named zone (Elasticsearch's `calendar_interval` + `time_zone`); the contract carries the presentation zone for it, and using it is the same future vizfootprint decision |
| `normaliseInstants` output (UTC `Z`, one precision) | the precondition of `SeriesPoint.t`'s lexicographic order and `IntervalClause`'s string bounds |
| `period.queried` (inclusive), for a dataset from exactly one call | the series' x domain; otherwise the rows' extent, labelled (§ 8) |
| a `TimeRange` `[from, to)` | an `IntervalClause` `[from, last instant before to]`, **inclusive at both ends** (SQL `BETWEEN`), converted per § 3.3; a brush `[lo, hi]` comes back as `[lo, hi + 1 step)`. vizfootprint's "half-open" `IntervalBounds` (one side `null`) is an unbounded side, not an excluded end, and is never used for a closed window |
| the presentation zone | the caller's `formatDate` |

The adapter from one to the other would live in the host or a bridge package, not in vizfootprint.

### 10.5 The metrics dashboard

The host's metrics dashboard has the richest declared time model in the codebase, in a private
vocabulary (`host:be-server/metrics/server/source-adapters.mjs` · `windowTime`, `table(…,
temporalKind)`). Its capability fields — absolute range, maximum range, readable direction — map onto the tool's
declared `period`, so the dashboard reads those from the tool instead of keeping its own table; its
presets stay its own:

| Dashboard field | Library source |
|---|---|
| `windowTime.windows` (`1h`, `6h`, `24h`) | **stays app configuration**: these are the dashboard's presets, not asks — a tool's `askOrAssume` choices exist only on an `ask` rule, so a tool with `assume` would have none |
| `windowTime.absoluteRange` | the tool's `forms` include a `bounds`, `joined` or `object` form |
| `windowTime.maxRangeHours` | `maxRange`; the default `windowTime` sets none, so absent means no cap on either side |
| (none today) — which side of now the source can show | `direction` |
| `temporalKind: 'time-series'` | a dataset axis with `aggregate: 'raw'` or an interval |
| `temporalKind: 'window-rollup'` | a period, no axis (one summary over the whole window) |
| `temporalKind: 'latest-sample'` | `readAt` only |
| `temporalKind: 'inventory-snapshot'` | no period, no axis |
| the history adapter's `bucket_seconds` from the range length | the derived interval (Grafana's rule), with the clamp recorded |
| the dashboard's time range | the run input `time.window` (§ 4), the same `TimeRange` the chat resolves — one range object across panel, chat and dashboard |

### 10.6 The lens

agentfootprint-lens reads none of this today (`lens:src` has no `period`, `readAt` or `timeAxis`).
It gains: the clock stamp and each call's `dispatchedAt`; each reading (quote → parts → candidates
→ how one was chosen: policy, ask, answer; the reader's `kind`); the conversion rows,
`period-differs-from-asked` and `model-chosen` first; the period verdicts; the dataset axis,
`naive-values` included. The
lens learns each row before any tool mints it ([../honesty/results.md](../honesty/results.md) § 3.6).

---

## 11. The configuration

One builder option, one run option, and the tool's declaration. v1 keeps the switches to the few
that have two careful answers (TQ23); every other behaviour is a fixed law until a bench shows it
needs a switch.

```ts
import { Agent, defineTool, englishTimeReader } from 'agentfootprint';

const clientActivity = defineTool({
  name: 'client_activity',
  description: 'Client operations on the storage cluster over a look-back.',
  inputSchema: {
    type: 'object',
    required: ['window'],
    properties: { window: { type: 'string', pattern: '^-?[0-9]+[smhdw]$' } },
  },
  askOrAssume: { window: { assume: '-1h' } },
  period: {                            // facts about the tool, never policy
    forms: [{ kind: 'lookback', argument: 'window', signed: true, units: 'smhdw' }], // seconds opted into
    direction: 'past',                 // a log store holds no tomorrow
    retention: '30d',
    granularity: '1m',
  },
  execute: async (args, ctx) => { /* ctx.time.asked = { from, to, edge: 'exclusive' } as instants */ },
});

const packetRecords = defineTool({
  name: 'packet_records',
  // …
  period: {
    argument: 'window',
    accepts: ['signed-lookback', 'iso-range', 'wall-range'],   // sugar over `forms` (§ 7.1)
    zoneArgument: 'timezone',
    direction: 'past',
    maxRange: '24h',
  },
  // …
});

const agent = Agent.create({ provider, model })
  .tool(clientActivity)
  .tool(packetRecords)
  .time({
    zone: 'America/Los_Angeles',   // optional fallback; each run's own zone wins (§ 4)
    reader: englishTimeReader(),   // no default: without a reader, the person's words are not read
    policy: {
      dateOrder: 'ask',            // '10/09/26' → the readings as choices
      year: 'ask',                 // a date said without a year
    },
  })
  .limitsTravelWithTheAnswer()
  .build();

await agent.run({
  message: 'Show client activity 10/09/26 8 AM to 8:40 AM PST',
  time: { now: message.sentAt, zone: session.zone },  // the message's time and the person's zone
});
```

**v1 switches:**

| Option | Default | Why that default |
|---|---|---|
| run `time.zone` / `.time({ zone })` | the run's zone, else the builder's fallback; with neither, `run()` is refused | a zone per person; a silent server zone is the most-cited failure in the research (TQ10) |
| run `time.now` | the turn's start, recorded `nowSource: 'default'` | admitted like any default (TQ5) |
| run `time.window` | none | a window set in a UI, recorded as `control` (§ 4, TQ26) |
| `reader` | **none** | reading the person's words is armed separately; no reader means no `time-reading` rows and no word-driven asks (T-words, § 5.4) |
| `policy.dateOrder` | `'ask'` | no silent MDY (dateparser's documented trap) |
| `policy.year` | `'ask'` | a year the person did not say is a guess, and near New Year the current and previous years are both plausible (dateparser's `PREFER_DATES_FROM` exists for exactly this) |
| `policy.abbreviations` | absent — no map ships | a map the APP declares, `{ PST: { zone: 'America/Los_Angeles', offset: '-08:00' } }`; regional and literal readings are offered together only when their complete intervals differ. An unmapped civil zone remains a question; an unmapped elapsed label is quoted beside UTC as not converted, with the one meaning confirmation retained (§ 6.4) |
| tool `period` facts | absent: nothing checked | `direction`, `retention`, `maxRange`, `granularity`, `filtersToAsked` are facts about the tool (§ 7.1); a tool never sets policy |

**Fixed laws in v1**, each a switch later only if a bench shows the need:

| Behaviour | v1 law | A later switch would add |
|---|---|---|
| presentation | the zone the person meant, else the run's; the reader's `locale`, or a locale-neutral ISO form with the zone named when no reader is armed | `present: { zone, locale }` |
| the end of "to 8:40" | end of grain, recorded — except an o'clock range end, which ends AT the hour (§ 3.3, TQ9) | `endEdge: 'exact'` |
| a wall time in a DST gap or overlap | ask, with both instants (Temporal's `reject`) | `dst` |
| a zone abbreviation | asked as a zone (`format: 'zone'`) unless the app declares `policy.abbreviations` (landed with the reader follow-ups: `{ PST: { zone, offset } }`, as data; no map ships — a shipped US table is an owner call); a mapped abbreviation whose DST state disagrees is offered BOTH ways — a literal `PST` is −08:00, so correcting it to −07:00 is a guess, and the host itself refuses a mismatch (`host:be-server/timeContext.ts` · `zoneMismatch`) | `abbreviationMismatch` beyond `'ask'` — not added: one careful value is a law, not a switch |
| parts of a day, night words, calendar spans | not read (§ 5.3) | `partsOfDay` (a table applied in `resolve.ts`) |
| the model's window differs from the person's | record and run (§ 7.3, TQ6) | `mismatch: 'refuse'` |
| a turn with no time words | carry the last window through a recorded row (§ 5.6, TQ17) | `carry: 'off'` |
| a range to a look-back-only tool | the covering look-back, recorded as wider (§ 7.2, TQ8) | app policy `widen: 'refuse'` |
| a retention check | from the tool's `retention` alone | nothing: a second `checks.retention` would duplicate the tool's fact |
| clocks across sources | a label, for declared wall-clock zones only (§ 9.6) | nothing |
| a reader of `kind: 'model'` | confirmed through the ask, else "not sure" (§ 5.5) | nothing |

---

## 12. Byte identity and the honesty contract

### 12.1 Off means byte-identical

- **Step T1 is a refactor with named behaviour changes, not a pure one.** Moving three grammars
  into `time/` must keep every byte reference in `test/core/tools/reference/` unchanged.
  Merging them could change five behaviours; two are taken and three are avoided by design. Each
  row is a changelog line (the taken ones) or a pinned test that it did not happen (the avoided
  ones):

  | # | Change | Why it happens | Ruling |
  |---|---|---|---|
  | a | An `iso-range` argument of `2026-02-30T08:00Z` (or any day past the month's end) is **newly refused**; `declare.ts` · `ISO_INSTANT` + `Date.parse` rolls it to 2 March | the strict profile is day-checked | **take it** — a tool was being sent an instant nobody asked for |
  | b | An `iso-range` argument with hour `24` (`2026-10-09T24:00Z`) is **newly refused**; `Date.parse` reads it as the next midnight (measured on Node for this page) | `instantOf` refuses `hour > 23` | **take it**, same reason |
  | c | Lower-case `t`/`z` and the leap second `:60` would be **newly accepted** if arguments used `instantOf` as it is — `coverage/period.ts` · `INSTANT` has `[Tt]`/`[Zz]` and allows second 60 — and a backend such as Python's `datetime.fromisoformat` may reject both after the library passed them | one parser, one profile | **avoided by two profiles** (§ 3.1): `lenient` (today's `instantOf`, for a period a result declares — byte-identical) and `strict` (upper-case `T`/`Z`, no `:60`, day-checked — for a value the library sends to a tool). Under `strict`, today's refusals of `t`, `z` and `:60` stand |
  | d | A digit cap: the in-flight `INTERVAL` is `[1-9][0-9]{0,5}`; `declare.ts` · `LOOKBACK` is `^[1-9][0-9]*[mhdw]$` with no cap, so a merged capped grammar would **newly refuse** `1000000m` | two grammars, two caps | **no cap in the merged regex**; a look-back keeps today's acceptance. The axis's cap (unshipped) goes with it |
  | e | Adding `s` to the look-back would **widen `lookback` for every existing declarer**, whose backend may not take seconds | one grammar, one unit set | **not done by default**: the unit set is per use, a look-back's default stays `mhdw`, and `s` is opted into through `units` (§ 7.1, TQ11) |

- Without `.time()` and without a new `ToolPeriod` field, no row, event, served byte or ask changes.
  One refusal is new off the arm (T3): `time` passed to an agent without `.time()` is refused by
  name, because a door that ignored it would look configured and do nothing.
- A tool's new `ToolPeriod` fields serve bytes only inside that tool's own schema and results (the
  honesty design's clause 7).

### 12.2 The seven clauses

| Clause | The time layer |
|---|---|
| **Declare** | The app: `.time()` (a fallback zone, the reader and its `kind`, the v1 policy) and the run's clock, zone and optional `window`. The tool: `period` capabilities (`forms`, with today's single-argument spellings as sugar) and facts (`direction`, `retention`, `maxRange`, `granularity`, `filtersToAsked`), over MCP in `_meta.agentfootprint.period`; `period` and `timeAxis` on results and datasets. The person: through the time ask, or a window set in a UI (`control`). A strategy's reading is a reading, never evidence by itself. A malformed declaration is refused at definition, at dispatch and at MCP ingest, and never repaired. |
| **Verify** | Instants with offsets (the strict profile for anything sent); IANA zones; `from < to`; the quote is a substring of the message; a bound call's value equals its mention's range; the tool's `direction`, `retention` and `maxRange` against the clock; the conversion's exactness; the dispatch drift. All deterministic — and none of them verifies a `model` reader's meaning, which is why its readings are confirmed, not trusted. |
| **Record** | One `clock` stamp per turn (`nowSource`, `zoneSource`); `clock-on-resume` when a resume passes a different `time`; `dispatchedAt` on each call row; one `time-reading` row per mention (quote, parts, candidates, reader id, version and kind, the tzdata version, how chosen), read back on resume and replay; a `control` window; `time-carried`; the argument row gains `window`, `converted`, the mention it is bound to, and `model-chosen` when it differs; period rows gain `period-differs-from-asked { missing, extra }`, `period-shifted` and `partly-beyond-retention`; `clocks-differ`; the axis's `naive-values`, `dst-ambiguous` and `dst-gap` counts. Events carry names, enums and counts; values live in the rows. |
| **Resolve** | **Ask**: an ambiguity the policy cannot settle, a DST gap, an unknown zone, a `model` reading to confirm. **Assume**: a policy choice, recorded (`dateOrder: 'DMY'` says so on the row); a carried window. **Refuse**: every reading outside the tool's `direction`, a range wholly beyond `retention`, a range wider than `maxRange`, a multi-day range to a `day`-only tool, a run with no zone, and — only under later opt-ins — a widening (`widen: 'refuse'`) or a mismatching model window (`mismatch: 'refuse'`). **Record and run**: a model-chosen window (the v1 law); a covering look-back. **Flag**: differs-from-asked, shifted, partly beyond retention, clocks (a label). |
| **Fold** | New reasons: `time-assumed` (a policy picked among readings), `period-differs-from-asked` (`missing` → "not sure"; `extra` alone → TQ8), `model-chosen` against the person's window, `period-beyond-retention`, `clocks-differ` (label only). New lineage kind `derived-from-reading`, folded like `argument-assumed`. Nothing here can support "known"; only `said` parts at grain, `answered` values and a `control` window count as the person's. |
| **Serve** | The model: one registered sentence naming the person's resolved window(s) in each tool's form, on the tools that declare a period — library text, so its spellings are `derived-from-reading`, never evidence; the refusal corrections. The tool: `ctx.time`, over MCP in the call's `_meta.agentfootprint.time`. The person: the time ask; the limits lines in the presentation zone. The lens: the rows. |
| **Arm + measure** | `.time()` arms the clock, the ask and the checks; the reader is armed on its own (`reader`, no default); a tool's `period` fields arm conversion for that tool. Each paid step has a bench (§ 13). |

---

## 13. Implementation plan

Every step follows the honesty design's checklist
([../honesty/README.md](../honesty/README.md) § 7): tests of all seven types, every byte
reference, served sentences registered in `test/modelFacingSurfaces.test.ts`, a
`ledgerRowIsWellFormed` arm per new row kind, the folder README, a CAPABILITIES row, a `.changes`
fragment, a feature example, the docs site budget measured after the last code change, and
delivery only when the host re-pins and the behaviour is counted by hand.

Benchmarks run on Haiku 4.5 only, inside a budget the owner approves per cell. Steps marked $0 are
deterministic and are measured over retained recorded runs or unit tables, with no model call.

| # | Step | Ships | Arm (off ⇒ byte-identical) | Needs | Tests (beyond the checklist) | Bench |
|---|---|---|---|---|---|---|
| T0 | **This page** | `docs/design/time/` | — | — | — | — |
| T1 | **One owner** — *landed; implementation note T1 below* | `src/time/` `instant.ts` (two profiles), `duration.ts` (per-use units), `zone.ts`, `range.ts` (the § 3.3 edge conversions, `parseRange` / `spellRange`); `period.ts`, `declare.ts` import from it; the § 12.1 rows settled and pinned | none (refactor + the two named refusals) | TQ1, TQ11 | property: every instant the lenient profile accepted before is accepted after (`periodVerdict` byte-identical, inclusive); every `iso-range` argument accepted before is accepted after except rows a–b; `1000000m` still accepted; `30s` still refused for a default look-back; round-trip `durationMs` ↔ `spellDuration` and `parseRange` ↔ `spellRange`; every § 3.3 boundary round-trips; DST table for 20 zones through `Intl` | $0 |
| T2 | **The declared time axis, on T1** — *landed; implementation note T2 below* | the in-flight `feat/dataset-time-axis` rebased: `time/axis.ts`, `normaliseInstants` as a read-side view with the value check, the `naive-values` status replacing "(or are UTC)", the fall-back overlap rule (§ 8); `artifacts/` re-exports | a dataset declares `timeAxis` | T1 | epoch-s / epoch-ms / mixed offsets normalise to sorted UTC; offset-less values under a zone-less `iso` axis are counted (or refused, by choice), never read as UTC; two `01:30` rows across a fall-back resolve by row order, a lone one is `dst-ambiguous`; stored bytes unchanged | $0; host panel hand count |
| T3 | **The clock and the presentation** — *landed; implementation note T3 below* | run option `time` (`now`, `zone`, `window`), `.time({ zone })` as the fallback, the `clock` stamp with `nowSource` / `zoneSource`, `clock-on-resume`, `dispatchedAt` on call rows, the checkpoint arm, `present.ts` (the said end; locale-neutral with no reader), `periodLine` in the presentation zone | `.time()` | T1 | the clock survives pause/resume unchanged, and a resume passing a new `time` is recorded, not applied; no zone anywhere → the run is refused; `dispatchedAt` after a resume is the resume's; `nowSource: 'default'` recorded; limits line golden files per zone, "to 8:40" shown as 08:40 | $0 |
| T6a | **The reader port and the resolver** — *landed; implementation note T6a below* | `TimeReader` (`kind`, `version`, `locale`), `TimeParts`, `resolve.ts` over parts + clock + the v1 policy (`dateOrder`, `year`) and the fixed laws (DST, end edge), the `time-reading` row (reader version, tzdata version) read back on resume, the `saidByPerson` gate, the `model`-reading rule | `.time({ reader })` | T3 | against a **fixture reader** that returns fixed parts: every candidate for `10/09/26`, a bare `8:40`, a DST overlap; an out-of-text quote is refused; a replay never calls the reader; a library-written `role: 'user'` turn is never read | $0 |
| T4 | **The time ask** — *landed; implementation note T4 below* | `InputField.format` (refused unless `type: 'string'`), re-validation of shape, order and zone, labelled choices, catalog reasons (TQ7), MCP `date-time` mapping | a `format` field or `.time()` | T3, T6a | answers out of order, zone-less, in a DST gap → re-ask with `refused` and `repeat`; a `model` reading offered to confirm | $0; host hand count |
| T5a | **Declared mapping and exact conversions** — *landed; implementation note T5a below* | `ToolPeriod.forms` (bounds, joined, object, day, lookback with `units`) and the sugar (`accepts`, `wall-range`, `zoneArgument`); the facts `direction`, `retention`, `maxRange`, `granularity`, `filtersToAsked`, `wallZone`; `_meta.agentfootprint.period` read by `readToolExtras`; the exact rows of § 7.2; `ctx.time` in process and in `_meta.agentfootprint.time`; fill from one mention (a `control` window included), binding by quote, the record-and-run law for a differing model window; the tool facts join T4's re-validation | a tool's new `period` fields | T4, TQ1 | every exact row of § 7.2; a two-argument epoch-ms Python tool over the mock MCP client; a model window that differs → runs, row `model-chosen`, fold "not sure"; a drill-down and a comparison call run untouched; "this morning vs yesterday morning" from the fixture reader → two mentions, no fill, each call bound by quote | $0 |
| T5b | **Widening and pre-dispatch refusals** — *landed; implementation note T5b below* | the inexact rows of § 7.2 (the covering look-back, `day` wider, `filtersToAsked`), the dispatch drift § 7.4, the refusals (outside `direction`, wholly beyond `retention`, over `maxRange`, a multi-day range to a `day` tool, a `wall` DST gap), `partly-beyond-retention` | a tool's new `period` fields | T5a | every inexact row of § 7.2 and every row of § 7.4; a range half inside `retention` dispatches; a future window to a `past` tool is refused with the reason | $0 |
| T6b | **The English default and the paid bench** — *landed (the bench not yet run); implementation note T6b below — owner decision "Always confirm" (TQ29): every chat reading is proposed and confirmed, never said* | `englishTimeReader` (a tokenizer; the v1 rows of § 5.3), the served sentence (TQ13), the lazy ask wired to real words | `.time({ reader: englishTimeReader() })` | T5b | the host's field sentences as the table ("10/09/26 8 AM to 8:40 AM PST" → a zone ask for `PST`, "yesterday", a future date); every non-v1 row of § 5.3 reads "unreadable" | **paid**: the provoking set — calls with the right window, and absolute windows asked of a look-back-only tool (wrong-window answers, armed vs unarmed); needless-ask rate on controls |
| T7 | **Evidence lineage at grain** — *landed; implementation note T7 below* | `forms.ts` · `timeFormsOf` with its `said` and `derived` lists; the lineage kind `derived-from-reading`; the gate asks it; the private table from `fix/person-values-normalized` retires | `.time()` | T6b; `fix/person-values-normalized` landed first (TQ25) | "8 AM" vs `8:00`/`08:00` → `said`; a corrected abbreviation, an implied year, `-07:00`, `08:41`, the served sentence echoed → `derived-from-reading`, never "known"; a time no reading produced still fails; the landed fix's cases still pass after it retires | $0 over retained recordings: false "not traced" on time values |
| T8 | **Result checks** — *landed; the bench ran (NOT-MEASURABLE, implementation note T8 (8))* | `period-differs-from-asked { missing, extra }`, `period-shifted`, `period-beyond-retention`, `clocks-differ` (declared wall-clock zones, a label); fold reasons; limits lines | the results layer + `.time()` | T5b, T3 | a tool clamping 30d to 7d (`missing`); a covering look-back (`extra`); a look-back after a 30-minute pause (both); an inclusive `queried.to == asked.to − 1 step` reads as covered; `Z` vs `-07:00` periods raise no `clocks-differ` | **paid**: false "not sure" rate on correct answers (Q33's cell R3 method) |
| T9a | **Lens** (lens repo) | the rows of § 10.6 | the lens's own | T8; floor = the af release that ships T8 | lens fixtures per row kind | $0 |
| T9b | **Host panel** (host repo) | the rules of § 10.3, `time.window` from a brush | the host's own | T2, T3, T5a; floor = the af release that ships T5a | the panel's hand count | $0 |
| T9c | **Metrics dashboard** (host repo) | the mapping of § 10.5 | the host's own | T5b; floor = the af release that ships T5b | the dashboard reads a tool's `period` instead of its table | $0 |
| T9d | **vizfootprint adapter** (host or a bridge package) | the contract of § 10.4 | the adapter's own | T2; floor = the af release that ships T2; the owner's go | an adapter table test | $0 |
| T10 | **Host migration** | the host shrinks to `.time()` configuration plus, optionally, its reader strategy; `queryWindowFlow.ts`'s provider wrapper, `windowCapability.ts`'s probing and the zone tables go; the tools mint `period` and declare capabilities | host | T6b, T8 | the host's gate, with dummy keys | Haiku re-run of the host's field cases, before vs after |

**Implementation notes.**

- **T1.** Landed as written, with four smallest faithful choices. (1) The dataset time axis
  shipped on main before T1 (`artifacts/timeAxis.ts`, with its `INTERVAL` digit cap and an
  `Intl`-only zone check), so T1 leaves it untouched and T2 folds it: § 12.1 row d's "the axis's
  cap (unshipped) goes with it" is now a shipped cap, and dropping it — like refusing `PST` there
  — is a behaviour change T2 names in its changelog line. (2) `Intl` is more forgiving than § 3.2's
  `ZoneName`: on Node 22 it accepts `PST` (reading it as `America/Los_Angeles`), `EST` (as
  `America/Panama`) and a bare offset (`+05:30`), so `zone.ts` · `isZoneName` adds a shape rule
  (`Area/Location`, or `UTC` / `GMT`) before asking `Intl`. (3) Nothing is exported from the package
  in T1 (TQ16: nothing is public until T3); the folder is internal and its README says so. (4) The
  look-back row of § 3.3 is `[until − L, until]`, both ends inside, so `range.ts` ·
  `lookbackRange` reads it back as half-open `[until − L, until + 1 ms)` (the inclusive-span rule
  with a 1 ms step), and `lookbackOf` inverts it.

- **T2.** Landed with these smallest faithful choices. (1) There was no branch to rebase: the axis
  had shipped on main, so `artifacts/timeAxis.ts` MOVED to `time/axis.ts` (its five internal
  importers repointed; `artifacts/index.ts` re-exports it and `normaliseInstants`, so the package
  surface only grows). The two behaviour changes T1's note foresaw are named in the changelog: an
  `interval` has no digit cap (`duration.ts` under `AXIS_UNITS`), and a `zone` goes through
  `zone.ts` · `isZoneName`, so `PST`, a bare offset, `utc` and `EST5EDT` are refused at mint and an
  older ticket carrying one reads `malformed`. (2) The view's shape: `NormalisedAxis` is
  `instants | naive-values | refused`; `count` is `naive + dstAmbiguous` (the two "clock unknown"
  counts), and `dstGap`, `unreadable` and `missing` are counted under every status. `points` are
  sorted in time (ties by row), each carrying its row index, spelled at the column's finest
  precision with a fixed-width fraction — `instant.ts` · `spellInstant` drops trailing zeros, and
  `…:00Z` would sort after `…:00.5Z` as text. (3) "Rows not in time order" is made exact: over the
  zoned wall values in row order, a value not after the one before it is a step back; the column
  can place overlap values only when every step back lies between two overlap values of the same
  day, and a day places them only with exactly one step. An EQUAL repeat is a step (the two-`01:30`
  case), so a column that repeats wall times elsewhere (long format, one row per series) places
  none — counted `dstAmbiguous`, never guessed. (4) Under a zoned axis, a value that carries its
  own offset is read as that instant. A date alone (`2026-09-14`) is naive under a zone-less axis
  and midnight wall time under a zoned one. Epoch values must be numbers, read through their
  decimal spelling (so `…400.123` is exactly 123 ms); an exponent spelling, a digit string or a
  year past 9999 is `unreadable`. (5) No ledger row kind, served sentence or byte reference: the
  view is a pure read-side function; the Record clause's axis counts are its fields until a
  consumer records them. The feature example is the existing
  `examples/artifacts/dataset-time-axis.ts` (a `normalise` region), where datasets are taught.

- **T3.** Landed with these smallest faithful choices. (1) **Where the rows live.** The one
  honesty ledger (`AgentState.findingsLedger`, filed through `findings/ledger.ts` ·
  `recordFindings`), three new kinds owned by `time/rows.ts`: `clock` (one per run, filed
  last in seed — `stages/seed.ts` · `stampClock` — after `anchorTurnNumber`, so its `turn` is
  final), `clock-on-resume`, and `call`. The design's "call row" had no existing shape (the
  argument and period rows exist only under their layers), so a `call` row is ONE per dispatched
  call, filed just before `tool.execute` at both of ToolCalls' execute sites (the batch loop and
  the check-in resume door) — a call that never reached a tool files none. "The checkpoint arm" is
  `core/checkpointLedger.ts` · `ledgerRowIsWellFormed` routing the three kinds to `rows.ts` ·
  `timeRowIsWellFormed`, plus the ledger restore armed under `.time()` so a continued
  conversation keeps each turn's clock. No row fires an event (the `conflict` precedent), and
  nothing is served to the model, so no sentence is registered; the armed byte reference is
  `agent-time-clock`. (2) The `control` window rides the `clock` row (`window: { from, to,
  source: 'control' }`) rather than a fourth kind: it is a run input stamped at the same moment.
  (3) **Two spellings of the run input.** `run({ message, time })` as designed, and
  `AgentRunOptions.time` for the doors with no message bag (`followUp`, `resume`,
  `resumeOnError`); the input wins, as `identity` does. `time` passed to an agent WITHOUT
  `.time()` is refused (a door that ignored it would look configured and do nothing) — the one
  behaviour change off the arm, named in the changelog. (4) **Frozen means across a pause.** Every
  pause is raised in ToolCalls, in two shapes: the pausable handler's pause (a check-in, a
  middleware ask, a tool's own pause), whose resume enters the `resume` door, and the inputs
  layer's argument ask, which pauses through `interrupt()`, so its resume RE-RUNS `execute` from
  its top. `clock-on-resume` is filed first thing at BOTH entries (`stages/toolCalls.ts` ·
  `recordClockOnResume`); the passed value is taken once (`ToolCallsHandlerDeps.time` ·
  `takePassedOnResume`), so the resumed leg files it once whichever door it came through and a
  fresh run files nothing. It compares the passed values with the kept `clock` row as text (the
  record keeps spellings); a paused turn with no clock (written by a runtime without the layer)
  files nothing. `resumeOnError` and a continued conversation are new runs and stamp their own
  clock. **A turn `run()` did not start** — the agent's chart mounted in a composition, which
  passes no `time` — stamps the builder's fallback zone with the turn's start (`zoneSource:
  'builder'`, `nowSource: 'default'`, the record a `run()` with no `time` files), and is refused
  when there is no fallback (`Agent` · `seedClockDraft`); the draft `run()` read ends with that
  `run()`, so an earlier direct run's clock is never stamped on a later turn. (5) A zone is recorded **as the app wrote it** once
  `zone.ts` · `isZoneName` accepts it: `Intl`'s canonical form can be an older link the person
  never named (`Asia/Kolkata` → `Asia/Calcutta` on Node 22). (6) **Presentation.** No reader
  exists yet, so `present.ts` is locale-neutral only (`2026-10-09 08:00–08:40
  America/Los_Angeles (UTC-07:00)`; each end's offset when a span crosses a DST change) and the
  presentation zone is the clock's; the `locale` arm arrives with the reader (T6a). `.time()`
  takes `{ zone }` only — `reader` and `policy` are refused until their steps ship, rather than
  accepted and ignored. `periodLine` under the arm renders each end as declared (a declared period
  is inclusive) and reads `; read at …` in place of the parenthesis; unarmed it is byte-identical.
  (7) Both wall-clock reads (a default `now`, `dispatchedAt`) are spelled at fixed width
  (`toISOString`), so they compare as text; an app's `now` may be a strict instant (kept as
  written) or a `Date` (spelled so).

- **T6a.** Landed with these smallest faithful choices. (1) **The files.** `time/reader.ts`
  (the port, `readerIssue`, `checkReading`), `time/resolve.ts` (`resolveMention`,
  `chooseReading`, the v1 `TimePolicy`, the checks for a recorded candidate and choice), a fourth
  row kind in `rows.ts` (`time-reading`, `timeReadingRows`, `readingsOf`), `zone.ts` ·
  `tzdataVersion`; `.time()` takes `{ zone?, reader?, policy? }` (`clock.ts` · `readTimeOptions`),
  and a `policy` without a `reader` is refused (it would look configured and do nothing). Types
  only from the main barrel (TQ12). (2) **One row per mention — and one when there is none.** A
  message with no mention files ONE `time-reading` row with `mentions: 0` and no mention fields:
  without it a `resumeOnError` retry (which re-seeds the same turn) could not tell "read, nothing
  found" from "never read", and would call the reader twice for one message — the laundering path
  § 5.5 closes. **The replay rule** is therefore "a turn that already has `time-reading` rows is
  read back, never re-read" (`stages/seed.ts` · `readTimeWords` asks `rows.ts` · `readingsOf`); a
  pause never re-enters seed, so its resume cannot re-read either. A retry keeps the first
  attempt's reading, resolved against that attempt's clock. (3) **How a reading settles** is a
  recorded `choice`: `only` (every candidate left names one window), `policy` (the policy removed a
  reading — `time-assumed`'s raw material), `open` with the questions an ask must settle
  (`date-order`, `year`, `meridiem`, `dst`, `zone`, `parse`, `confirm`) — T4 raises the ask — or
  `none` (`unreadable`, `unsupported`, `no-candidate`, `excluded-by-policy`). The policy's `year`
  takes `'ask' | 'current'`: the candidates are the clock's year and the one before, and "always the
  previous year" is no rule anyone writes. (4) **The gate** reads only this turn's entry, and only
  when `lib/saidByPerson.ts` · `isSaidByPerson` accepts it; a composed run's message
  (`messageFrom: 'composed'`) is never read, so an agent with a reader registers as a reader of
  that marker (`core/messageFrom.ts` · `readsMessageFrom`) and `run()` forwards it to it. (5) **An
  out-of-text quote** refuses that mention (`refused: 'quote-not-in-text'`), and the row keeps NO
  text — a quote the person did not write is not the person's words; malformed parts refuse the
  mention (`malformed`); a reading that is not `{ mentions: [] }` fails the run, naming the reader
  (never a guess at what it meant). Bounds on the record: 16 mentions, 4 parses. (6) **What v1
  resolves.** A day word (`relative: { day, offset }`) and a look-back; a part of the day, a
  calendar week / month / year, a window anchored on the previous one and a look-back inside a
  range are named `unsupported`; a range whose `to` wall time is earlier than its `from` with no date said ("11 PM to 1 AM") is not rolled into the next day — it resolves to no candidate (`none / no-candidate`), honest and asked, never guessed. A said zone is an IANA name or a numeric offset (`Z`, `±HH:MM`,
  `±HHMM`, `±HH`; noted `offset-said`, the window's `zone` stays the clock's); any other token is
  asked (`needsZone`). A two-digit year takes the clock's century (noted `century-implied`). A day
  starts at its first instant (Temporal's `startOfDay`, `wallToInstant(…, 'compatible')`). A range
  side takes the day and the zone the whole mention or the other side said, and the sides must
  agree on date order and year. `TimePart` gains `second` (a said second) and `duration` (a
  look-back's length), and `ReadingTags` gains `endMeridiem` (a range's `to` side) and each
  candidate `parse` (which parse it came from). (7) **Not in this step.** The presentation stays
  locale-neutral in the clock's zone — the reader's `locale` is on every row for the step that
  first shows a reading to a person — and nothing is served to the model (so no sentence is
  registered and the request bytes equal the reader-less twin's). No new byte reference: the rows
  carry the runtime's tzdata version, and every existing reference (the T3 armed one included) is
  unchanged.

- **T4.** Landed with these smallest faithful choices. (1) **Where the re-ask happens.** At the
  resume door, the partial-answer precedent: `tools/inputRequest.ts` · `applyInputResponse` asks
  the one judge (`time/ask.ts` · `checkTimeAnswer`) for every `format` field in the reply; a
  refused answer is not taken, and the same ask (same `requestId`) comes back with
  `refused: { answer, reason }` — only the refused fields' values — and `repeat: { count }` (no
  `previousAnswer`: the refused answer never reached the record), its fields `missing` again even
  when optional, so `Agent.resume`'s existing branch returns the pause and nothing runs. A
  refused answer counts as an answer: `repeat.count` is "the person already answered this ask",
  so it feeds the answered-ask count a tool's own later re-ask of the same declaration reads
  (`InputRepeat`). When a later reply is ACCEPTED and answers again every field a `refused` names
  (`refused.answer` — the door's own, or an app's), that refusal is dropped from the next pause
  (`inputRequest.ts` · `refusalStillStanding`), so a UI never says "not accepted" beside a field
  it just took; the `repeat` mark stays, a fact about the turn.
  `Agent.resume` passes the paused turn's KEPT clock zone (`time/rows.ts` · `clockOf` on the
  checkpoint's ledger) and the app's overrides (`Agent` · `timeAnswerContextOf`). No run starts, so
  no row is filed: there is no new row kind (no `ledgerRowIsWellFormed` arm) and nothing reaches
  the model (no sentence registered; the request bytes equal the format-less twin's). A `strict`
  field's non-choice answer is a malformed reply (`InputRequestError`), as any `enum` answer is
  today. (2) **The DST check** needs a zone, so it is armed by `.time()` alone; for an instant
  WITH an offset "in a DST gap" means a wall time the zone skips written with one of the two
  offsets around the change — the same wall time in another offset is that instant and is taken.
  Without `.time()` a `format` field is judged for shape, order and offset only. (3) **The
  catalog** is `src/locales/timeAsk.ts` · `defaultTimeAskMessages` (one key per refusal code,
  plus the ask's questions and the confirm label), exported from the main entry and, beside the
  other catalogs, `agentfootprint/observe`. The override door is `.time({ messages })` — the one
  builder option (§ 11) rather than a new method; an agent without `.time()` speaks the defaults.
  `time/` stays a leaf: the judge returns codes with facts, the caller passes the catalog.
  (4) **Labelled choices and the model confirm.** `InputField.labels` (one per `enum` choice) and
  `strict` (only on a `format` field with choices). `ask.ts` · `timeAskOf` builds the field an
  `open` reading needs — the candidates as labelled `time-range` choices, a zone abbreviation as a
  `format: 'zone'` field, a `kind: 'model'` window as the library's reading to confirm — but the
  runtime does not raise it yet: the lazy rule (§ 5.2) raises a word-driven ask only when a tool
  that declares a period is about to be called, and binding a reading to that call is T5a's. The
  labels are the first place a reading meets a person, so the reader's `locale` arm landed here:
  `present.ts` renders through `Intl` in that locale (the zone's short name), and `readerIssue`
  refuses a locale `Intl` cannot read at the builder. (5) **MCP.** The library has no
  elicitation door (`mcpServe` cannot pause; the client handles none), so the mapping ships as a
  pure adapter pair for a host, `mcp/elicitation.ts` · `elicitationOf` /
  `answerFromElicitation`: a range is two `date-time` properties joined back as `from/to`; a time
  field's choices travel as `enum` + `enumNames` beside the free-entry properties (`<id>.other`
  for an instant or a zone) unless `strict`, and the answer names one or the other; a number or
  boolean `enum` has no MCP spelling and is refused. (6) The inputs layer's own batch ask
  (`arguments/ask.ts`) is untouched: its fields carry no `format` until T5a joins the tool facts.

- **T5a.** Landed with these smallest faithful choices. (1) **The files.** `time/convert.ts`
  (the forms, the sugar, each form's own rules, the exact rows — `convertExact` — the inverse a
  binding reads — `readBack` — and the facts against a range — `periodFactProblem`),
  `time/bind.ts` (the turn's windows read from the record — `turnWindowsOf` — and one call's
  decision — `callWindowOf`), `time/wire.ts` (`TimeContext`, versioned `version: 1`); the
  declaration stays owned by `tools/declare.ts` (`ToolPeriod` grows; `periodFormsOf`,
  `periodArgumentsOf`, `periodArgumentOf` — the results layer's join key, the first form's first
  bound when there is no single `argument` — and `periodFactsOf`). (2) **Where the record lives.**
  "The argument row gains window, converted, the mention…" became ONE new time-layer row per call,
  `call-window` (`rows.ts` · `CallWindowRow`, its checkpoint arm in `timeRowIsWellFormed`): a
  form's bounds span two ruled arguments, and one call has one window. It carries `how` (`filled`
  · `bound` · `model-chosen` · `model` · `unread` · `not-filled` with `why`), the form index,
  `asked` (the range the call asks for), `person` (the person's window: range, source, mention),
  `by` and `rounded`. The argument rows keep their vocabulary and gain one value: `matched:
  'mention'` (a fill from a `rule` reading, or a sent value whose declared quote names the
  mention and whose window it is); a `model` reader's window adds `reading` (it folds "not sure"
  through `argument-read`); a UI window is `app` with `appSource: 'time.window'`. No fold reason
  was added: a `model-chosen` window folds "not sure" through the argument row
  (`argument-unverified`) until T8's `period-differs-from-asked` — only when that row is
  untraced; a differing window whose rows trace to a result (`source: 'result'`) folds "known"
  until T8. (3) **The arm** is `.time()` plus
  a tool whose period names a form — today's `{ argument, spelling }` sugar included, since it IS
  a form; without `.time()` a new field is judged and read, and nothing is filled, filed or
  handed (every byte reference unchanged). (4) **Exactness.** An ISO or wall bound is written to
  the second (to the millisecond only when the instant needs it), and an inclusive `to` is the
  last instant at that precision (`…08:40:59`); read back, a bound's precision is how it was
  written. A `wall` or `date` bound is exact only when the tool reads back the same instants — a
  doubled hour is not exact (the DST-gap refusal is T5b's) — and a `date` bound needs a zone as a
  `wall` one does. A `from` bound is always inclusive (`edge: 'exclusive'` on it is refused). TQ18 is enforced:
  a `bounds` form's `to.edge` and an `object` form's `edge` are REQUIRED — refused at definition
  and dropped at MCP ingest when absent (`convert.ts` · `formIssue`); only the sugar (and the
  `joined` form it writes) defaults to `inclusive`. A
  look-back window goes to a bounds form as `[now − L, now)`, and a binding recognises that
  spelling as the look-back. "A range ending at now" means its end within the tool's
  `granularity` (one minute when none) of the clock's `now`; moving the end to now, or growing the
  length to the units, is recorded `rounded`. (5) **The fill.** "Exactly one mention resolves"
  counts every mention that kept its quote (resolved or still open) plus the `control` window: a
  message with one settled and one open mention fills nothing. Every argument of every form must
  be missing (a zone argument sent alone blocks the fill); a filled call's other forms'
  arguments are left alone — no row, no default, no ask. An `open` reading fills nothing and the
  tool's own rule applies: the lazy word-driven ask is raised with the English reader (T6b); the
  carried window (`time-carried`) is not in this step. (6) **The binding.** A declared quote names
  a mention when one holds the other, case and whitespace aside; when it names several, the one
  whose window the sent value is wins. The binding raises the argument rows to the person's words
  (`said`, `matched: 'mention'`) ONLY when the quote itself checked out (found in the person's
  words, nothing `failed`) — a made-up quote that merely CONTAINS the mention, or another runner's
  words, keeps its failed verdict and runs as sent, like a value binding (`resolve.ts` ·
  `checkUnderWindow`). A differing window runs as sent
  under declared sources too — the v1 law — so a present period value that the source check would
  have asked about (`asked: 'unverified'`) is no longer asked when the turn has a window of the
  person's; a value bound by VALUE runs with the check's own verdict (never raised to the person's
  words). (7) **An `object` form's argument carries no rule** (a ruled argument is flat in v1, so
  the rule law cannot extend to it): it is filled only from the person's window and files no
  argument row. (8) **`ctx.time`** is read off the call's `call-window` row at dispatch (`asked`
  absent when no form read the call back), in process on `ToolExecutionContext.time`, over MCP in
  the `tools/call` request's `_meta.agentfootprint.time` (`mcpClient` sends it, the mock client
  hands it to a handler's second argument, `mcpServe` hands a readable one to the served tool).
  (9) **The facts join the re-validation** in two places: `ask.ts` · `checkTimeAnswer` takes a
  tool's facts and the clock for a `time-range` answer (four catalog keys:
  `answer.time-future`, `answer.time-past`, `answer.beyond-retention`, `answer.over-max-range`)
  — a seam with no production caller yet: no `InputField` carries a tool's facts in T5a, so those
  four sentences are not served until a field does; the batch ask's answer for a period argument is read back through its single-argument form
  and asked again (`invalid-answer`) outside the facts — the refusal of an exhausted ask names the
  fact (`arguments/ask/validation.ts` · `factExpectation`, registered as served). Refusing a CALL on its facts
  is T5b's. (10) The design's "this morning vs yesterday morning" test is "today vs yesterday": v1
  resolves no part of the day (T6a note (6)).

- **T5b.** Landed with these smallest faithful choices. (1) **No new row kind.** The record rides
  the two rows T3/T5a own: `call-window` gains `how: 'refused'` (with `refused` — the fact codes of
  `convert.ts` · `periodFactProblem`, `beyond-retention` rather than § 7.2's
  `period-beyond-retention`, which is T8's result check — plus `multi-day` and `dst-gap`, the latter
  naming its `argument`), a widened fill's `sent` with either `differs: { extra }` or
  `trimmedByTool`, and `partlyBeyondRetention`; the `call` row gains `drift: { byMs, outcome:
  'redrawn', form } | { byMs, outcome: 'shifted' }` (§ 7.4's `converted, drift` and
  `period-shifted { by }`). Both arms of `rows.ts` · `timeRowIsWellFormed` grew with them. (2)
  **The refusal door** is the one the unreadable-rules refusal already uses
  (`ArgumentResolution.refused`, the argument-refusal shape), with the registered sentence
  `arguments/serve/refusals.ts` · `timeRefusal` — past tense, naming only the declared fact and an argument
  name, never the window's value (it may be the person's). A refused call files no argument row:
  its `call-window` row is the record, as a call whose rules cannot be read files none. The facts
  are checked on the person's window before a fill and on the read-back window of a sent one (the
  model's value is refused, never rewritten). (3) **Widening is a fill's alone** — a sent value is
  never converted. A covering look-back or day whose read would exceed `maxRange` is skipped (the
  asked window fits, so this is `not-filled`, never a refusal); `why: 'no-exact-form'` now means
  "no form holds it, exactly or widened" (the row vocabulary kept). **Amended (time follow-ups,
  packet "lookback", 2026-09-30):** that `not-filled` let the tool's own rule stand in for the
  person's window — a look-back tool's `assume: '1h'` ran on "yesterday" when its `maxRange` could
  not reach it, and on a window still running. Such a window is now REFUSED, `no-form-holds`, and
  `no-exact-form` is no longer filed (kept in the row vocabulary so an older record reads). The
  one answer every door asks is `convert.ts` · `convertForTool`; a covering look-back exactly
  `maxRange` long is read (its inclusive end no longer counts one millisecond against it).
  **Amended (maxRange edge, 2026-09-30):** that rule lived in the widening alone, so the
  person's own look-back and the model's sent one (`window: '24h'` to `maxRange: '24h'`) were
  still refused `over-max-range` by `periodFactProblem`. `maxRange` is an inclusive ceiling on a
  window's reach, first instant to last, with ONE owner, `range.ts` · `reachMs`, asked by the fact
  check and the widening alike — the verdict reads the instants, never the spelling. A
  range already ending at now
  (within the step) stays the exact row. (4) **No fold reason yet.** TQ8's "not sure" for a read
  with `extra` is T8's (`period-differs-from-asked` is its fold reason); until T8 a widened fill's
  standing comes from its argument rows, the note tells the model the value reads a wider one, and
  the row carries `differs.extra` for T8 to read. (5) **Drift** is measured where § 7.4 says, at
  dispatch, against the `call` row's own `dispatchedAt` (`stages/toolCalls.ts` · `timeAtDispatch`,
  both execute sites), in either direction (an app `now` ahead of the wall clock drifts too). Only
  the LIBRARY's look-back fill is redrawn — § 7.4's "tool has an absolute form → the asked range"
  row read under § 7.3's law that a present value runs as sent: the model's own look-back is
  `shifted` even when an absolute form exists. The redraw rewrites the arguments at dispatch, the
  `wants` resolution's precedent; the argument rows keep the look-back filed before dispatch, the
  `call` row's `drift.form` says what ran, and the note's fill clause is omitted (the fill did not
  run as written — may omit, never deny). The redrawn range is the `call-window` row's `asked`.
  (6) **A DST gap** can only be SENT: an instant always has a wall time, so a fill never lands in
  one; a sent wall bound in a gap is refused (`convert.ts` · `wallGapArgument`), a doubled hour
  still reads `unread` and runs as sent, and a `date` whose midnight the zone skips stays
  `unread`. (7) **One T5a gap closed on the way:** a window the model sent in one form left another
  form's missing `ask` arguments to be asked, so the model's own look-back to a tool that also
  takes bounds paused instead of running; those arguments are now an alternative not taken
  (`arguments/resolve.ts` · `untakenFormArgumentsOf`), as a filled call's already were. Later closed
  under the same law, a window is owed ONCE: a period LEFT OUT entirely was still ruled argument by
  argument across forms — an assumed look-back beside asked bounds was filled AND asked, a pause for
  a second window the tool refuses — and without `.time()` sent bounds were handed the assumed
  look-back too. Now the form the call sent, else the form the rules owe (kept answers, else the
  ASSUMED form, else the first form's own asks), is the window and the other forms are untaken
  (`tools/declare.ts` · `sentFormOf` / `owedFormOf`, `time/periodForm.ts` · `untakenBesides`); inner dispatch owes
  and names the window once. (8) **Not
  in this step:** § 9.1's `partly-future` (a range straddling now to a `past` tool dispatches
  unmarked), and nothing new is exported — `CallRow['drift']` and `CallWindowRow['refused']` name
  the new shapes without adding API-reference routes.

- **T6b.** Landed with these smallest faithful choices; the paid bench is its own stage and has
  not run. (1) **The files.** `time/readers/english.ts` · `englishTimeReader` (a tokenizer;
  its word table is data inside the file, because `time/` is a leaf — a second language moves
  it beside `src/locales/`; `readers/` imports only the port, pinned); `resolve.ts` ·
  `withZoneAnswered`; `windows.ts` · `readerWindowsOf` and `TurnWindows.open`; the sentence in
  `arguments/serve/windows.ts` · `timeWindowsLine` (served through the `arguments/serve.ts`
  facade); the window field in `arguments/ask.ts` (`AskField.window`, `planAskFields`'s plan,
  `bindAnswer`); the plan in `stages/argumentAsk.ts` · `windowPlanOf`. Exported: `englishTimeReader`
  and `EnglishTimeReaderOptions` (TQ12). (2) **What "unreadable" covers.** Every phrase of the
  "later" rows, and more it recognises as time — week days, named months, "ago", spans in words
  or in units a look-back cannot take, a look-ahead, an ordinal day, `8 o'clock`, and a v1 phrase a
  modifier changes (`since`, `before`, `after`, `around`, `until`, `earlier`, `…to now`) — is ONE
  mention quoting the WHOLE phrase: reading `yesterday` out of `yesterday morning` would widen what
  was said. An unreadable mention still counts as a mention (the T5a fill rule), so "yesterday
  morning" beside "today" fills nothing. A bare hour (`8`) is a time only as a range's first side
  whose second carries a meridiem; an abbreviation is tokenized only from a closed list, and only
  right after a date or time (so `8 AM NAS` is not a zone). A leading-zero `08:00` stays am/pm-open
  — the tokenizer says what was written, and the resolver asks. (3) **The sentence** (TQ13) names
  only SETTLED windows, in each tool's form — exact, else the wider read the fill would use, said
  so; a value the tool's view hides is named hidden. **Placement (the T6b bench's pre-run check,
  the step-7b serving strategy):** it is ONE request-only `user` line appended LAST to the request
  — the conclusion at the decision point, never a tool description — composed at the slot's one
  decoration site from the tools really served (`arguments/serve/windows.ts` · `timeWindowsLine`), carried
  on `timeLine` (`{ iteration, text }`, served only on the iteration that composed it, so classic
  mode's cached slot never serves a stale line) and appended by `callLLM`; `servedView` rebuilds it
  (reason `time-window-line`). A settled window is named in the person's zone with its source and
  each period tool's values, and the answer is told to state it; a quote still PENDING (a proposal
  the person has not answered, `bind.ts` · `pendingQuotesOf`) names no window — only that it is not
  settled and the NEXT STEP that asks the person: the call with the period arguments left out, not a
  question about the time in the reply and not a written window (which runs unconfirmed). The first
  paid run (`bench/time/runs/haiku45-t6b`, stopped at 78 of 390) showed why the move must be named
  as the next step: the line phrased as "the person has not confirmed…" sent Haiku to ask the person
  in prose on 15 of 18 readable runs, so no confirmation opened. Once a call of the turn already ran
  on a written window (`ReaderWindows.ranUnconfirmed`), the line names the limit an answer states
  instead of the move. The mount hands the windows in (`AgentChartDeps.timeReader`, both
  chart shapes); the seed's static twin carries none (no reading exists at seed — the findings-offer
  precedent). The `control` window is not named (the arm is the reader's). (4) **The lazy ask
  replaces a tool's OWN ask** for its period arguments: a tool whose rule assumes the period keeps
  its default under an open reading (unchanged from T5a). One window field serves every call of
  the batch left open. A zone answer re-reads the mention with the answered zone in place of each
  token the layer cannot read (`withZoneAnswered`); one window binds, several become the follow-up
  question in the same ask (`AskProgress.next`). § 6.3's facts rows landed with it: only the
  readings every member tool's facts allow are offered, and when EVERY reading of the open mention
  breaks a tool's facts, `bind.ts` · `fillWindow` refuses the call before any ask (`how:
  'refused'`, no `asked`); after a zone answer, the same case refuses the calls through the batch
  ask's exhausted refusal. (5) **The record.** The answered window is filed `answered` per argument
  it filled and filled with `ArgumentFill.window` (+ `wider`); the note's window clause gains
  `from: 'answered'`. The call's `call-window` row, filed before the ask, stays `not-filled` /
  `open-reading` — so `ctx.time.asked` is absent on such a call; no new row kind, no new byte
  reference (every existing one unchanged). Three sentences registered: the served time sentence,
  the answered-window clause, and two expectations of an exhausted window field
  (`WINDOW_FORM_EXPECTATION`, `WINDOW_ZONE_EXPECTATION`). (6) **The leftover rule** (fourth review round — the contract changed). Three rounds showed a
  deterministic English grammar cannot PROVE it read a whole range: connector lists leaked `til`,
  `→`, `~`; the clause rule that replaced them leaked a clause mark before a capital
  (`8:40 AM, Till 9.30`, `Start: 8:40 AM\nEnd: 9.30`), ranges to an event (`8 AM until the
  deploy`) and word-list gaps (`today until april`). So, in the spirit of § 5.5 (ask when unsure,
  never guess), a reading is the person's words only when it is COMPLETE: after removing every
  phrase the reader parsed, the WHOLE message holds no token of a broad, conservative
  time-or-range set (`readers/english.ts` · `leftoverOf`: any digit; number, hour and ordinal
  words; day, relative, week day and month words; units; parts of the day; range words `to`,
  `until`, `till`, `til`, `through`, `thru`, `between`, `from`; `and`/`plus` after a time; a dash,
  arrow, tilde, `..`, `…`, `/`, `&`, `+` between tokens). An INCOMPLETE reading names its tokens
  on the port (`TimeMention.leftover`, checked verbatim) and is never filed as `said`: its row
  records `confirmNeeded: { leftover }`, its candidates carry `said: []`, its choice stays
  `open` with `confirm` (`rows.ts` · `needsConfirm` — one owner, also asked after a zone answer),
  `bind.ts` · `settledCandidate` settles nothing from it, and the lazy time ask (T4) offers the
  reading to confirm or replace — "I read only “8:40 AM” as a time, not “til 9.30”. Is this the
  window you mean?" with the label "I read <window> — is that the window you mean?" (catalog
  keys `ask.confirm-part`, `choice.confirm-part`); the answer is filed `answered`. The clause
  machinery (`settleClauses`, `CLAUSE_MARK`, `TIME_LIKE`) is deleted; the grammar keeps its one
  allow-list of the connectors it READS, and `..` joins a range (`2026-09-26 08:00..08:40`).
  **The trade-off, owner-approved:** more confirmations — `9 AM and 3 retries`, `I want to see
  yesterday` (`to`), `logs from yesterday` (`from`), `errors in the last 2 hours to date` all
  confirm; an extra confirmation is honest, a partial reading recorded as said is not. A time
  said with no word or mark of the set (`8 AM for the whole sprint`) was the remaining gap — (7)
  closes it for a point time. Pinned by `english-reader.test.ts` (every row the three reviews
  cited is confirmed or unreadable, never said; a generated matrix of v1 phrase × separator ×
  opener × time-like tail, reversed and with seeded fillers, where a reading is said only when
  the tail lies inside a mention and an independent oracle finds nothing time-like outside every
  mention; exact controls stay said) and `english-run.test.ts` (a half-read range pauses on the
  confirmation, and the tool runs only on the person's answer).
  (7) **A point is not a window** (fifth review round — the class closed by SHAPE, not by
  words). Every round leaked the next word or mark (`8 AM forward`, `post 8 AM`, `>8 AM`, `start
  8:40 AM, end 9:30 PM`, `8 AM into 9 PM`, `8 AM ⇨ 9 PM`), so the library, not the reader,
  decides when a `rule` reading may be the person's window (`rows.ts` · `confirmNeededOf`, one
  owner, with `isWindowComplete`): a reading that names ONE clock time or instant with no second
  bound is never filed as said — its row records `confirmNeeded: { point: true }` and the ask
  offers it ("I read 08:00–09:00 — is that the window you mean?"); a message with more than one
  mention confirms every reading (`confirmNeeded: { several: true }`) unless the two were read as
  one range. Only a WINDOW-COMPLETE reading, alone, may be said: a range whose bounds were read
  in one span, a relative span (`last 2 hours`), a whole calendar unit (`yesterday`,
  `2026-09-26`). The reader's scan counts marks by RULE (`readers/english.ts` · `COUNTED_MARK`:
  any `\p{S}`/`\p{P}` but sentence punctuation, quotes and brackets, unless alone between two
  letters). `confirmNeeded` gains `point` and `several` beside `leftover` (at least one key; the
  checkpoint door checks it); a `model` reading is unchanged (it always confirms). The price, in
  the direction of (6): a point time (`at 8 AM`) and two separate days (`today vs yesterday`) now
  pause for a confirmation where they were filed as said. **The known limit:** a window-complete
  reading beside an open-range word the scan does not list (`errors yesterday henceforth`) is
  still read as the day and filed as said — pinned as the limit in `english-reader.test.ts`; the
  paid bench measures how often it occurs.
  (8) **An allow-list, not a deny-list** (sixth review round — the contract flipped; TQ27). Five
  rounds each found the next spelling the scan missed, and the sixth found two classes that are
  no open-range word: a zone named in words or as an IANA name beside a calendar word
  (`yesterday London time`, `server time`, `in Asia/Kolkata` — the day filed in the run's zone,
  8 to 17 hours off) and a look-back anchored to an event (`the last 2 hours of the outage`,
  filed as a look-back from now). English has an endless tail, so the English reader stops
  listing what to distrust and TRUSTS a short allow-list, grown only from evidence
  (`readers/english.ts` · `isAllowListed`): (i) a RELATIVE SPAN from now — `last|past N
  minutes|hours|days|weeks`, `the last|past hour|day|week` — which needs no zone; (ii) an
  EXPLICIT ISO-8601 instant or range whose every bound carries an offset or an IANA zone. Every
  other form it reads — calendar words, a date or clock time with no zone, a range in words, an
  abbreviation — carries `confirm: true` on the port (`reader.ts` · `TimeMention.confirm`,
  checked: only `true`, only beside parses), recorded as `confirmNeeded: { form: true }` beside
  `leftover`/`point`/`several` (`rows.ts` · `confirmNeededOf`, the one owner; the checkpoint door
  checks the key), and is offered through the time ask pre-filled with the reading AND its zone
  (`choice.confirm`: "I read “yesterday” as Thu, Oct 8, 2026, PDT in America/Los_Angeles — is
  that right?"; both confirm labels take `{{zone}}`), so a person who meant London time corrects
  it in one answer. The allow-list lives in the READER, not the library: it is a claim about
  what one reader reads right, which a bench measures per reader; a fixture or app `rule` reader
  keeps vouching its own forms. The library's shape law stays the floor, with one exemption: an
  explicit instant (`rows.ts` · `isExplicitInstant` — a year-dated date, a clock time, `Z`, a
  numeric offset, `UTC` or an IANA name) is no point the library widened; its window is the
  instant at the grain written. The scan grows too, conservatively: `time`, the IANA area words
  (so `Asia/Kolkata` counts although its `/` sits between letters), anchors and open ends
  (`preceding`, `prior`, `pre`, `post`, `onward`, `forward`, `hence`, `henceforth`,
  `thereafter`), exclusions and filters (`excluding`, `except`, `outside`, `weekdays`,
  `business`, `working`), and `of` right after a look-back. `previous N …`, `last N seconds` and
  a bare `last week` are no longer read (unreadable). **The trade-off:** every calendar word now
  pauses once for a one-answer confirmation where it was filed as said (`yesterday` to a
  look-back-only tool included); a day read in the wrong zone, recorded as the person's words,
  was the worse failure. **The known limit now:** a look-back from now beside an anchor word the
  scan does not list (`logs last 2 hours surrounding the outage`) — pinned in
  `english-reader.test.ts`. Pinned also: every row the six reviews cited is confirmed or
  unreadable, never said; each allow-listed form is said; a seeded property — a message whose
  time content is off the allow-list never yields said, and every said quote matches an oracle of
  the two forms written apart from the reader.
  (9) **Position, not a word list, around an allow-listed span** (seventh review round; TQ28).
  Round 6 made the reading's FORM an allow-list, but what stood around it was still judged by
  `LEFTOVER_WORDS`, and round 7 found the same leak in new words: a look-back tied to an event
  (`last 2 hours ending at the outage`, `as of the deploy`, `ahead of the release`, `in the
  incident`), excluding a period (`without the outage`, `but not the outage`), beside a place
  (`the last 3 days in London`, `last 2 hours Berlin`), and an explicit instant with an open end
  or an approximation (`newer than 2026-10-09T08:00Z` — which means from then until now — `at
  least …`, `… give or take`) or a place (`2026-10-09T08:00Z in Tokyo`). The rule is now
  structural (`readers/english.ts` · `endsItsClause`, the one owner of what may stand around a
  said span): an allow-listed span is said only when nothing but spaces and closing marks follow
  it up to its clause end (end of message, a line break, `.` `?` `!` `;` — a comma is NOT a clause
  end), the next clause does not open with a bending word, and nothing before it in its clause is
  a bending word (`BEND_WORDS` — English prepositions, negators and anchor participles, a CLOSED
  class, so it can be complete) other than the plain lead-in `in|over|for [the]` right before a
  look-back or a range's own opener (`from`, `between`). Anything else carries `confirm` and is
  offered with the reading and its zone. `LEFTOVER_WORDS` stays — it names what was not read in
  the question and guards the message's OTHER clauses — but `of` right after a look-back
  (`SPAN_OF`) is deleted: the position rule owns it. **The trade-off:** more confirmations —
  `errors in the last 2 hours on node 11`, `last 2 hours, on node 11`, `… please` all confirm now.
  **How the allow-list grows:** a new form, lead-in or safe tail joins only when the paid bench
  shows it read right; the position rule is never relaxed by listing words that may follow.
  **The known limit now:** a later sentence that bends the look-back without opening with a
  bending word (`Show the last 2 hours. Only the outage window.`). Pinned: every row the seven
  reviews cited is confirmed or unreadable; the terminal controls (`any errors in the last 2
  hours?`, `show the past week.`, `2026-09-26T08:00-07:00/2026-09-26T08:40-07:00`) stay said; a
  seeded property — any allow-listed span followed by any non-empty tail in its clause — is never
  said.
  (10) **Always confirm — the OWNER'S DECISION (2026-09-30; TQ29), superseding (6)–(9).** Seven
  review rounds each found the next spelling that a word list (6), a shape rule (7), an allow-list
  (8) and a position rule (9) misread and filed as said. The owner decided: a time phrase typed in
  CHAT is NEVER filed as the person's words; the reader only PROPOSES. The law moved into the
  LIBRARY, for every reader of either kind (`rowsBuild.ts` · `timeReadingRows` passes `confirm: true`
  for every reading: candidates `said: []`, choice `open` with `confirm` — the policy may still
  narrow the readings). Deleted: the English reader's allow-list (`isAllowListed`), position rule
  (`endsItsClause`, `BEND_WORDS`) and leftover scan (`leftoverOf`, `LEFTOVER_WORDS`, `COUNTED_MARK`);
  the port's `TimeMention.leftover` / `confirm` (a mention carrying either is now `malformed`);
  `rows.ts` · `confirmNeededOf` / `ConfirmNeeded` / `needsConfirm` / `isWindowComplete` /
  `isExplicitInstant`; the catalog's `ask.confirm-part` / `choice.confirm-part`. The reader keeps its
  parsing as the pre-fill proposer (unreadable → no pre-fill; the tool's own rule asks). Every
  reading is offered through the time ask pre-filled and editable, naming its window AND zone
  (`choice.confirm`: "I read “yesterday” as Thu, Oct 8, 2026, PDT in America/Los_Angeles — is that
  right?"); the form's answer is checked by the T4 re-validation. The answer is the ONE door by
  which a window of words becomes the person's: a new row, `time-answer` (`rows.ts` ·
  `TimeAnswerRow`: mention, window, zone, `how: 'confirmed'` — the click on a pre-filled reading —
  or `'edited'`), filed by `arguments/ask.ts` · `bindAnswer` beside the `answered` argument rows.
  `bind.ts` · `turnWindowsOf` reads it: the mention becomes an `answered` window (a picked look-back
  keeps its look-back), so later calls of the turn are filled from it (argument rows `answered` +
  `matched: 'mention'`; bound by quote → `answered` too), `stages/argumentAsk.ts` · `openReadingOf`
  does not ask it again, and the served sentence (TQ13) names it WITH ITS SOURCE ("Time words in the
  person's message, as the library holds them: “last 2 hours” → window "2h" (the window the person
  confirmed when asked what their words meant); …" — `edited` → "gave", a `model` reading → "a
  reading of the person's words they have not confirmed"). `WindowSource` gains `answered`; `said`
  stays in the union and at the checkpoint door only so a record an earlier version filed still
  reads. A tool whose rule ASSUMES its period is now asked too under an open reading
  (`arguments/resolve.ts` · `verifyPlan`): with every reading open, its default would otherwise
  silently stand in for "last 2 hours". A `model` reading is unchanged (it fills as
  `derived-from-reading`). **The trade-off:** one click before the first call that needs every time
  phrase, "last 2 hours" included. **Known limits:** `reactMode: 'classic'` caches its tools after
  the first iteration, so a window confirmed mid-turn is not served there (the later call is still
  filled from it); the call the ask answered keeps its `call-window` row `not-filled` /
  `open-reading`, so `ctx.time.asked` is absent on THAT call (the later calls carry it). **How it
  grows:** a form may skip the click only when a registered, committed benchmark shows the reader
  always reads it right. Pinned: `english-reader.test.ts` (every row the seven reviews cited, and
  every form the earlier allow-list filed as said, is a confirmation or unreadable as the RECORD
  files it; a seeded property finds no row said), `english-run.test.ts` (each is a paused
  confirmation naming window and zone; a confirmed pre-fill → `answered` + `time-answer` `confirmed`;
  an edited one → `edited`; an assumed period is asked; the served line after the confirmation names
  the window and its source), `period-run.test.ts` (the T5a fills now run on the call AFTER the
  confirmation; the served line before it names the confirmed window and its source).
- **T7.** Landed with these smallest faithful choices. (1) **The owner.** `time/forms.ts` ·
  `timeFormsOf` takes a `text` (the person's message, a typed answer, the app's prompt — only
  `said` spellings: the retired `tools/normalize.ts` · `dateAndClockForms` rules, moved as they
  were; its cases pass unchanged, and a seeded property pins the new code equal to the old table)
  or a recorded `window` (`said` + `derived`). The 24-hour pass restates the gate tokenizer's
  boundary inside the leaf (the leaf imports nothing outside `time/`); the property pins them
  equal. (2) **What is said under "Always confirm" (TQ29).** Every chat reading is filed with
  `said: []`, so the parts the person WROTE are recovered by resolving the recorded parses again
  (`withZoneAnswered` with the answered zone, the turn's recorded clock, `confirm: false` — never
  the reader) and taking the candidate whose range IS the confirmed window (`forms.ts` ·
  `writtenReadingOf`). Its `said` parts at its grain are the person's (`8:00`, `08:40`,
  `2026-10-09` for `10/09/26`, the two-digit year counted as said); the end-of-grain minute, the
  implied year, the abbreviation in effect, offsets, UTC and epoch spellings are derived. A window
  typed in the ask (`edited`) or set in a UI (`control`) is the person's in every part; a `model`
  reading, a confirmed window whose reading cannot be named, and a record the resolver cannot read
  name nothing as said (the safe direction). A bare month or day number and a UTC clock's 12-hour
  spellings are never derived — too common to be a lineage. (3) **The gate.** Order: exempt → the
  tools' results → derived. `EvidenceVerdict.derived` (present only when the gate was handed the
  list) holds the values found only in the library's spellings; `lookedUp` counts them. The turn's
  lineage has ONE reader, `stages/timeLineage.ts` · `timeLineageOf`: the windows' said spellings join the
  exempt corpus (`exemptFromRun`'s `timeSaid`), and the derived ones gain the values the library
  filled from a window into a call (`isWindowFillRow`) and the served time line's text. Because a
  window's converted values are the library's, `answeredValuesOf` stops exempting an `answered`
  period row filed beside a `time-answer` row of the same moment — with no `time-answer` row the
  answered values are unchanged. Armed through the inputs layer's Route arm
  (`InputsRouteArm.timeLineage`) when `.time()` is set beside the gate — the only configuration
  where readings, answers and fills exist. (4) **The record.** A new row kind, `time-derived`
  (`rows.ts` · `TimeDerivedRow`: `values`, at most 12, each at most 64 characters; the checkpoint
  door's arm in `timeRowIsWellFormed`), filed once per judged answer that STANDS — the clean path
  and the flagged or refused path, never a draft sent back for revision. (5) **The fold.** A new
  reason, `derived-from-reading` (layer 4, `not-sure`, `assess.ts` · `readTimeDerived` over this
  turn's rows), with its standing words (`compose.ts`) and its account line
  (`howSure.reason.derivedFromReading`) registered. **Known limits:** a turn with a revision or an
  answer-validation re-ask files a row per judged answer that stood, so an earlier draft's row can
  keep "not sure" on a later clean answer of the same turn (the safe direction); a value in the
  served time line is derived even where it is a tool name or argument word, which only matters if
  such a word is also an answer candidate. Pinned by `test/time/forms.test.ts` and
  `test/time/lineage-run.test.ts`; the landed fix's cases by
  `test/core/agent/evidence/person-values-normalized.test.ts`.

- **T8.** Landed with these smallest faithful choices; the paid bench is its own stage and has
  not run. (1) **The owner.** `time/check.ts` · `periodTimeCheck` — one pure check per judged
  call over what the record holds: the `call-window` row, the `call` row's `drift`, the declared
  periods and the tool's facts. What was READ, first found wins: the result's declared `queried`
  (§ 3.3's `[from, to + step)`, `step` the `granularity`, else 1 ms; several declared periods are
  several reads), else a widened fill's `sent` (unless `trimmedByTool`), else the asked range
  moved by a `shifted` drift, else the asked range (a fill, a binding, a redrawn look-back). What
  it is compared WITH: the call's `asked` — for `how: 'model-chosen'`, the person's window (§ 9.3
  folds through this one reason, as the T5a note foresaw; `against: 'person'` on the row). A
  refused, not-filled or unread call is compared with nothing. (2) **Two differences are not
  differences.** A piece no longer than 1 ms (a closed end read as open: a look-back's
  `[now − L, now]` against `[now − L, now)`, or a result that copied `ctx.time.asked.to` into an
  inclusive `queried.to` with no `granularity`), and § 7.4's first row ALONE: a call that sent a
  look-back (`drift.ts` · `sentLookback`, over the `call-window` row's `form` and the tool's
  forms), with no drift recorded, whose one declared read has the asked length and moved LATER by
  no more than the tool's step (one minute when none) — the tool's clock ran a little past `now`;
  that read is then the asked range. Dispatch drift only ever moves a read later, so a read moved
  EARLIER, a window sent as bounds, or a look-back with a recorded drift (`redrawn` ran as bounds;
  `shifted` is § 7.4's third row) is compared as read, and its `missing` stands — a day rounded
  back to midnight, an hour read 59 minutes early, a minute moved back with no step: each is "not
  sure" (§ 9.2), never a false "known". With a declared `granularity`, `queried.to == asked.to` is
  one step wider, as § 3.3 reads it. (3) **The record.** No new row
  for the checks: the call's `period` row gains `differs { against, asked, read, source, stepMs?,
  missing, extra }`, `shifted { byMs }`, `beyondRetention`, `partlyBeyondRetention` (§ 12.2's
  "period rows gain"), each only when it holds and only under `.time()` — the mount hands the
  layer the time rows only when the turn has a clock (`honesty/mounts.ts` · `timeOfBatch`), so an
  unarmed row is byte-identical; the arm is `periodRowIsWellFormed`. The event gains `timeChecks`
  (names, never a range). `period-beyond-retention` is a refusal the call-window row already
  carries (`refused: 'beyond-retention'`), or a read wholly before `now − retention`;
  `partlyBeyondRetention` folds nothing — the result's `held` decides (§ 9.4). (4) **The fold.**
  Two reasons, layer 3, "not sure": `period-differs-from-asked` (`missing` or `extra` — TQ8's
  default; a result declaring exactly the asked range clears it) and `period-beyond-retention`;
  each joins the call's `argument` row as a witness, like the verdict reasons. `period-shifted`
  and `clocks-differ` are not reasons: a shift folds through `differs`, and clocks are a label.
  (5) **Clocks.** A declared axis zone was an event only (`artifacts.minted`), and a reason or a
  line reads committed rows, so ToolCalls files ONE new row kind under `.time()`, `source-clock`
  (`rows.ts` · `SourceClockRow`, one per call and zone, the checkpoint arm in
  `timeRowIsWellFormed`); `clocks-differ` is READ from those rows (`check.ts` · `clocksDiffer`),
  never filed twice. A period's offset is never read. (6) **The lines.** Under
  `.limitsTravelWithTheAnswer()` with `.time()`, one line per call whose row carries a check,
  under `Period` after the declared periods (`coverage/period.ts` · `periodCheckLine`: "read
  less / more than was asked", "a shifted window", "a different window", with both ranges rendered
  to the second in the presentation zone), and a `Clocks` section (`clockLines`); the block now
  also prints when only these lines exist. The § 10.2 one-line-per-tool layout ("Period
  (client_activity): … — read …, wider than asked") is not adopted: the declared `Period:` line
  keeps its T3 bytes and the check's line follows it. **Known limits:** a typed answer carries the
  checks on the rows (`agent.findings()`), not in `answerCoverage`; a refused call's `period`
  row still reads `undeclared` beside `period-beyond-retention` (the T5b precedent: a refusal
  result declares no period); § 9.1's `partly-future` stays unchecked. Pinned by
  `test/time/check.test.ts` and `test/time/result-checks-run.test.ts`. (7) **Served to the model** (added before the paid bench, the owner's
  serving strategy: the library's conclusion, late, at the decision point). The same lines,
  composed by ONE owner for both readers (`coverage/timeLimits.ts` · `timeLimitLinesOf`; the
  limits block asks it for the person, the served line for the model with "the person's window"
  for "your window" and, of the clocks, only the label that two differ), join the ONE served time
  line (TQ13) after the windows' halves: `arguments/serve/clock.ts` · `timeLimitsSentence`, composed at
  the tools slot's decoration site from the mount arg `timeLimits` and appended LAST to every
  later request of the turn by `callLLM` — never to history, so `servedView` rebuilds it from the
  same `timeLine` key. The gate widens from `.time({ reader })` to `.time()`: without a reader the
  line is written only when it says something. A turn whose reads match serves nothing. The line
  opens by naming its source (`TIME_LIMITS_SOURCE`: a note from the library, not from the person —
  answer the person directly): the channel is a `user` message, and the bench's first paid rounds
  showed an unmarked line answered as the person's correction ("You're right"). (Since the time
  follow-ups' packet "serving" that opening belongs to the whole line, said once: `serve/clock.ts` ·
  `TIME_LINE_SOURCE`, applied by `timeLine`.) Pinned by
  `test/time/limits-served.test.ts` and its row in `test/modelFacingSurfaces.test.ts`. (8) **The bench** (`bench/time-checks/`, rule `time-rule-t8`,
  Haiku 4.5, arm off = the build before T8): round 2 (`bench/time/runs/t8`, 360 runs, $1.19) is
  NOT-MEASURABLE — every gated clause passed but A1 (claims past what was read), whose baseline
  claimed past on 13/79 answered provoking runs, under the registered 0.20 provocation floor. The
  fold agreed with the truth on 179/180 `on` runs (0/180 `off`), no T8 "not sure" on 75 covered
  reads, clocks labelled 17/17 and never on offsets (0/20), the line served on 104/104 checked
  runs, ×1.05 input tokens per call. Two things the rule does not gate: the baseline standing was
  already "not sure" on 105/106 missing-truth runs (the model writes its own bounds, so
  `argument-unverified` fires) — T8 adds the REASON, not the word; and after a pause the served
  "shifted window" line did not stop claims ("1 error in the last 30 minutes": 11/20 on vs 6/20
  off). TQ8's F rests on one run (1/1) — no decision. Rounds 0 and 1 were stopped at 41 and 46
  runs for the line's voice (answered as the person's correction) and a harness store bug.

- **Time follow-ups, packet "lookback" (2026-09-30).** A past window on a look-back-only tool now
  reaches the tool wider with its over-inclusion on the record, or is refused by name — never
  silently read as the tool's default. (1) **The asking call is recorded like any fill.** Binding
  the time ask's answer files a second `call-window` row for each call it filled — `filled`,
  `person.source: 'answered'`, with `sent` and `differs.extra` when wider (`arguments/ask.ts` ·
  `bindAnswer`); the call's LATEST row is its window, so `ctx.time.asked`, the clock at dispatch and
  the T8 result check (and the limits line: "search_logs read more than was asked") read the window
  the asking call really carries. Before, that call kept only `not-filled` / `open-reading`: the
  T6b mock's `abs-lookback` confirmation ran `1501m` with no `asked`, no over-inclusion row, and no
  limit served. (2) **No form holds it → refused** (`no-form-holds`, the T5b note (3) amendment and
  the § 7.2 row); an open reading a tool can read in NO reading is refused before it is asked, one
  it can read in SOME offers only those (§ 6.3). (3) **The served line concludes a refusal.** A
  refused window of the person's (its `call-window` row names the mention, or — an open reading
  refused in every reading — the row carries no range and the turn's one pending quote is it)
  becomes the refused part of the line: the refusal's own reason (`serve/refusals.ts` · `refusalReason`,
  the one text `timeRefusal` also serves), then "So the answer tells the person that … could not
  read that time, and claims nothing about it from …"; that quote is no longer pending for that
  tool. The T6b paid record's `future` case asked the same refused call until the budget ran out
  on 5/15 runs while the pending half kept naming it the next step. (4) **A start and end asked
  separately are one window** (`arguments/ask/validation.ts` · `pairsBroken`): the single-argument fact check
  could not judge one bound of two, so the unarmed arm's mock ran a future `start_time`/`end_time`
  pair to a `direction: 'past'` tool; the pair is now read back and judged together, asked again
  naming the fact, then refused. (5) **The checkpoint door** takes the open-reading refusal row (no
  range, no form, no person); it refused it before, so any later checkpoint of such a turn failed
  validation. Not done, named: the covering look-back the ask fills is spelled at the turn's
  `now`, so after the person's answer it runs `shifted` on a tool with no absolute form (recorded,
  and the check reads the missed front) rather than re-spelled from the dispatch clock; a quote
  pending for several tools still names a tool that will refuse it until that call is made (the
  pending sentence's "or the call is refused with the reason" keeps it true). Pinned by
  `test/time/lookback-only.test.ts` and `test/time/lookback-only-run.test.ts`.
- **Time follow-ups, packet "serving" (2026-09-30).** The late line's voice. (1) **One line, one
  opening.** The served time line is composed by ONE function, `arguments/serve/clock.ts` · `timeLine`
  (the windows' halves, then the limits), and opened ONCE with `TIME_LINE_SOURCE` — a note from the
  library that runs the tools, not from the person and not a correction from them — whichever halves
  it holds; no half carries its own (it replaces `TIME_LIMITS_SOURCE`, which opened the limits half
  only). Why: in the T6b paid run (`bench/time/runs/haiku45-t6b-r1`) the windows halves carried no
  opening, and 37 of 37 answers after "the person has not confirmed it" opened "You're right… I
  apologize" — the T8 failure again, on the half the T8 fix never reached. (2) **The unconfirmed
  call, in the library's voice:** "The library holds no confirmed window for “…”: the call that ran
  carried a window written into the call, not one the person confirmed. So an answer built on that
  call states that its window was not confirmed." — what the library holds, never what the person
  did not do. *Superseded by the follow-up below:* the T6b re-run on this wording
  (`bench/time/runs/haiku45-t6b-r2`, stopped at 92 runs) still drew "You're right… I apologize" on 7
  of 10 answers after it. The sentence is now a conclusion about the results in hand — "The results
  for “…” cover the window written into the call — the assistant's own reading of those words. So
  the answer gives those results and names that window as the assistant's reading of “…”." — no
  account of the call that ran and no negation of a confirmation (`serve/windows.ts` · `pendingSentence`);
  a 32-run probe drew 1 misread in 8 answers after it. (3) **A quote the library holds no reading of** (`windows.ts` ·
  `ReaderWindows.pendingZones`: no candidate, the choice open on `zone` — an abbreviation outside the
  app's map) no longer promises a form "which shows its reading": the pending half says the form
  asks the person for the zone (`serve.ts` · `formClause`). (4) **A shifted read is a conclusion.**
  A look-back that ran after the clock moved on (a check-in pause) is served to the MODEL as which
  part of the window its result does not cover, in the person's zone, and that the answer says so
  and claims nothing about it (`coverage/period.ts` · `shiftedConclusion`, the `'model'` audience of
  `periodCheckLine`) — never the two ranges left to compare; the person's limits block keeps its
  bytes. Each sentence is registered in `test/modelFacingSurfaces.test.ts`; `servedView` rebuilds
  the line from the same committed `timeLine` key, so the rebuild carries the opening byte for
  byte (`test/time-travel/receipt-conformance.test.ts`); without `.time()` nothing here runs.
  Not done, named: the durable root of the own-window rate (36/90 readable runs wrote their own
  window on a pending reading) is the § 7.3 dispatch law — "a present value runs as sent" — and
  routing such a call to the confirmation is an owner decision; this packet changes words only, and
  their effect is unmeasured until a paid Haiku re-run of T6b. Pinned by
  `test/time/late-line-voice.test.ts`, `test/time/limits-served.test.ts` and
  `test/time/english-run.test.ts`.

- **Time follow-ups, packet "gaps" (2026-09-30).** What an app switching to the layer found with
  a no-model probe of its own tool declarations, re-checked on 9.132.0 first. The owner's ruling
  for the packet: "you decide what is correct for the library". (1) **A reading waiting on its
  ZONE is open** (G1). `windows.ts` · `turnWindowsOf` recorded an open mention only when it had
  candidates, and a reading that waits on the zone the person wrote has none — so the lazy ask's
  `proposed` check (`arguments/resolve.ts` · `verifyPlan`, `turn.open`) never fired and a tool
  whose rule ASSUMES its period ran the default (`-30m`, source `default`) on "10/09/26 8 AM to
  8:40 AM PST". An open mention with no reading yet is now in `open` with no ranges (nothing to
  rule out); the one owner of "a time the person wrote that waits on them" is `windows.ts` ·
  `isOpenForPerson`. (2) **Words the reader could not read are asked, never defaulted** (G2).
  Decision: ASK, free entry, nothing pre-filled ("Which time did you mean by “yesterday
  morning”?", `format: 'time-range'`) — not "run the default and serve the conclusion". Why: the
  person wrote a time, so the always-confirm ruling (TQ29) already forbids the default standing in
  for it — the lazy-ask law said so for readable words and a tool whose rule assumes; an
  unreadable mention is the same words with less help, and running a window nobody asked about,
  even with a conclusion served, spends a call on the wrong time and leaves the standing to repair
  it. The answer goes through the window field the lazy ask already owns (`stages/argumentAsk.ts` ·
  `windowPlanOf`, `time/readingAsk.ts` · `timeAskOf` for a `by: 'none'` row), so it is judged
  as a time range at the door, converted into the tool's own form by `convertForTool` (which also
  closes the ASK-rule half: the tool's own format-less ask had handed a raw `a/b` interval to a
  tool that reads `a..b`), and filed `time-answer` `edited` + a `call-window` `filled`. The served
  line names the words as pending (`ReaderWindows.pendingUnread`, `serve.ts` · `unreadClause` — since the demo-video follow-up, `unreadSentence`, below):
  "the library could not read those words, so its own form asks the person which time they
  meant…" — the conclusion, late, at the decision point (the recency strategy). This REVERSES the
  T6b line "an unreadable mention offers no pre-fill: the tool's own rule asks" (pinned in
  `english-run.test.ts`, now asserting the one window field). Not done, named: two or more
  mentions still fill and ask nothing (`several-mentions`), so a tool whose rule assumes still runs
  its default beside "compare this morning with yesterday" — which mention a call means is the
  model's to say, through the quote; a bench would show whether the default needs asking there.
  (3) **The reader reads the field phrasings** (G3–G5): a named-month date (`date: fixed`, the year
  the policy's), a day word before `between` (the range's first side may follow the day:
  `english.ts` · `groupsOf` tests `between` before the group OR before its last phrase), and
  compact look-backs (`24h`, `6h`, `30m`); a compact unit it does not read is ONE unreadable
  mention, never none. Reader version `1.2.0`. (4) **The asked call's window is re-filed** (G6) —
  already closed on 9.132.0 by packet "lookback" (1); re-checked, nothing to do. (5) **One
  spelling** (G7): the served line and a later call's fill converted a confirmed look-back with
  its look-back (`[now − L, now)`, `…15:59:59Z`) while the time ask's own fill converted its range
  (`…16:00:00Z`). The one input is `windows.ts` · `windowToConvert` (the look-back kept when the
  answer is the offered look-back, `offeredLookback`), the one answer `convertForTool` — the
  served line now asks it too, so a window the tool would refuse names no values. (6) **A form's own
  `maxRange`** (§ 7.1). (7) **The control window is served** (G9): `ReaderWindows.control`, one
  sentence ("The window the person set in the app's time control is …"), under `.time()` with or
  without a reader — TQ26 makes it the person's own, and TQ13's "not named" had left every app to
  write its own prompt text. (8) **Exports** (G8): `presentRange` and `isZoneName` on
  `agentfootprint/time` (an app's panel shows the run's own label and checks a session zone the
  run's way), the `time-answer`, `time-derived` and `source-clock` row types on the root. What a
  bench would confirm (not run, no paid calls): the ask rate on unreadable phrases against the
  needless-ask rate on the T6b controls, and whether the `pendingUnread` sentence keeps the model
  from writing its own window. Pinned by `test/time/gaps-run.test.ts`, `reader-gaps.test.ts`,
  `form-max-range.test.ts` and `time-door.test.ts`.

- **Time follow-ups, G13 and G14 (2026-10-01).** Found switching the same app onto 9.134.0.
  (G13) **Two bare sides share a meridiem.** `resolve.ts` combined every am/pm reading of a
  range's sides that ran forward, so "September 29 8:45 to 8:55" was also offered as 8:45 AM –
  8:55 PM. Now (`builtOfAll` → `sharedMeridiemPairs`) two sides that say no meridiem share one —
  AM–AM and PM–PM — and cross the half-day only when no shared reading runs forward ("11 to 1" →
  11 AM – 1 PM and 11 PM – 1 AM overnight, the right side on the next day unless it has a day of
  its own). The 9.132 law stands: a bare first side takes the second side's SAID meridiem. Not
  done, named: a range whose two sides SAY a backwards meridiem ("11 PM to 1 AM") still names no
  window. (G14) **The control window is the turn's.** G9 served it only beside a served tool that
  declares a period, and only with the inputs layer armed, so an app that relied on it lost the
  range on a turn whose tools declare none. It is now served on every request under `.time()`
  (the slot loads `serve.ts` for it on a turn that carries a window, `servesTime`), with each
  period tool's values when there are any and the window alone otherwise; never without `.time()`.
  Pinned by `test/time/reader-edges.test.ts` ("G13"), `english-run.test.ts` ("G13") and
  `gaps-run.test.ts` ("G14"); the sentence variant is registered in
  `test/modelFacingSurfaces.test.ts`.
  (G15) **`.time()` with no zone known — asked, never guessed.** The app review found apps
  deployed without their zone setting could not arm the layer at all (a run with no zone was
  refused), so "Always confirm" silently became "never confirm". Decision: the clock records
  `zoneSource: 'unknown'` and spells instants in UTC; every reading that names no zone of its own
  is zone-pending (`needsZone`, a look-back too — its window would be shown, confirmed and converted
  in a zone nobody said), so the G1 path asks the zone FIRST (`ask.zone-unknown`); the answer
  re-reads the words in that zone, and holds for later turns (`zoneSource: 'answered'`,
  `rows.ts` · `answeredZoneOf` — a `time-answer` under an unknown clock for a mention with no zone
  token; a token's meaning is not the person's zone). Reasons: the instant is known without a
  zone, the person's words are not; refusing the run hid the gap instead of asking. The turn the
  answer is given in keeps its frozen clock (one clock per turn, and the control window's values
  and the fill must stay one spelling). Every shown time says why it is UTC (served clock, control
  line, limits `UNKNOWN_ZONE_LINE`), the tool's `ctx.time` carries `zoneUnknown`, and no wall time
  is judged under UTC. A zone passed by the app is byte-identical. Not done, named: a pending
  zone-unknown quote still reads "until it knows which time zone they name" in the served pending
  half; an edited answer's zone is the one its typed offsets match (the offered zone first).
  (G16) **The run clock is served.** Apps used to send their own "application clock" block; with
  the layer armed the model had no date on any turn. Decision: the turn's clock is the FIRST
  sentence of the one served time line on every request under `.time()` (`serve/clock.ts` ·
  `clockSentence`, mount arg `timeClock`), to the minute, with the weekday in the person's zone and
  the zone named — "This turn's time: …", not "It is now": the model-facing checker refuses a
  deictic present, and a resumed request is read after the frozen clock. One opening for the whole
  line (the measured law), so a request with nothing else to say gains 73 tokens (chars ÷ 4; the
  sentence alone 19) — pinned as a ceiling in `test/time/clock-served.test.ts`. Never without
  `.time()`; classic mode serves it on its first request only. Pinned by
  `test/time/zone-unknown-run.test.ts`, `clock-served.test.ts`, and the updated byte tests
  (`clock-run.test.ts`: an armed request is the unarmed one plus the one line).

- **Time follow-ups, the demo video (2026-10-01).** A demo of an app on 9.134.1 asked "which
  clients had slow operations yesterday morning": Haiku 4.5 asked the person in prose and made no
  call, so the library's free-entry ask never opened (the T6b runs: 15/15 the same). The served
  pending half read "The window for “yesterday morning” is not settled yet: the library could not
  read those words, so its own form asks the person which time they meant … So the next step is
  that call — not a question about the time in the reply". Following the playbook (record →
  served → late → phrasing): the record held `pendingUnread`, the line was served late, so the
  broken link was the phrasing — "could not read" came first and read as permission to ask, the
  next step came last. Now (`serve/windows.ts` · `unreadSentence`, replacing `unreadClause`) the line leads
  with the conclusion and the ONE next step, then the move not to make: "The library could not read
  “yesterday morning”, so the next step is to call client_activity with start_time, end_time left
  out: that call opens the library's own form, which asks the person which time they meant, with
  nothing filled in (or the call is refused with the reason). Do not ask about the time in the
  reply — the form asks it — and do not write a window into the call, which would run
  unconfirmed." Beside a reading to confirm or a zone to name, the one form names each quote with
  what it does. Measured under `bench/time/RULE-unread.md` (registered and pushed before the paid
  call; `runs/haiku45-unread`, 120 runs, $0.26): the free-entry ask opened 0/30 → 17/30, PASS —
  `yesterday-morning` 0/15 → 15/15; `last-week` 0/15 → 2/15. Not done, named: on "last week" the
  model still writes its own `7d` look-back 13/15 (then served "the results … cover the window
  written into the call"); controls unchanged (30/30 answered, no time ask). Pinned by
  `test/time/gaps-run.test.ts` and the registered surface in
  `test/modelFacingSurfaces.test.ts`.

**Why this order.** T1 settles the grammar every other step leans on and is free. T2 is already
written and only needs rebasing and the value check. T3 gives the first visible win (the limits
line in words) and is the clock every later check needs. T6a comes before the ask because the ask
offers the resolver's candidates, and it is tested with a fixture reader, so no English words and
no model call are needed yet. T4 then asks; it checks shape, order and zone, and the tool facts
join its checks in T5a, when they land. T5 is split so each half is small: exact conversions
first, then everything that widens, shifts or refuses. The paid bench waits for T6b, the first
step that reads real words, because every bench question starts from a person's words. T7 needs
recorded readings and retires the gate fix that lands now (TQ25). T8 needs the conversion rows.
Each consumer is its own packet in its own repo, pinned to the af release it reads. The host
migrates last, one piece at a time, each piece deleting app code.

**The host after T10.** The host keeps: its zone and policy values in `.time()`, its reader (if it
wants its own), the tools' declarations in `host:py-tools/server.py` (a `period` on each result and
the `period` capabilities in its tool metadata), and the panel's rendering. It deletes: the clock
and policy code in `timeContext.ts`, the provider wrapper in `queryWindowFlow.ts`, the capability
probe, the future check, and its private time vocabulary in the metrics adapters.

---

## 14. Open questions for the owner

**Answered 2026-09-30:** each question took its recommended answer (owner: "implement").

| # | Question | Recommended answer | Why |
|---|---|---|---|
| TQ1 | Split Q39's "never parses '2h'" into T-words and T-spellings (§ 5.4)? | **Yes.** It also reopens a narrower read for T8, as `period-differs-from-asked`'s `missing`. | The law protected the person's words; a tool author's `-40m` is a machine format, and converting it is what break 4 needs. |
| TQ2 | Supersede the honesty design's "an absolute compound window stays app code" (§ 1.4)? | **Yes**, with a pointer from that section to this page. | The owner's brief: a library for everyone. |
| TQ3 | Ship our own English reader, or wrap chrono-node? | **Our own, small, no dependency.** A chrono-node adapter can come later as an optional peer (`lib/lazyRequire.ts`) if a bench shows a gain; because a reader returns parts (§ 5.1), such an adapter is cheap. | chrono-node's default takes the first parse and hides the other readings — the ambiguity this layer must keep as data. (Its reading of PST as −08:00 in October is arguably the correct literal one, so it is not the reason.) |
| TQ4 | May a reader be async (an LLM-backed reader)? | **Yes, as `kind: 'model'`**: same parts shape, same checks, recorded with its id — but its readings are never `said`: they are confirmed through the ask or fold to "not sure", and resume/replay use the recorded reading, never a re-run (§ 5.5). | The checks verify shape, not meaning: a model reading "yesterday" as the wrong day passes every one of them. |
| TQ5 | When the app passes no `now`? | **The turn's start, recorded `nowSource: 'default'`.** | Admitted like any default; refusing would make every run option mandatory. |
| TQ6 | The model writes a window that differs from the person's: record, refuse, or replace? | **Record by default** (`mismatch: 'record'`): the call runs as sent, the row says `model-chosen, differs from the person's window`, claims about the person's window fold to "not sure". `'refuse'` with the corrected form is a later opt-in (TQ23). Never replace. | The shipped law (`tools/tools.ts` · `Tool.askOrAssume`: "a present value runs as sent, filed as the model's own"); refusing would also block drill-downs, comparisons and baselines. "Never overwrite" argues for recording, not refusing. |
| TQ7 | Who writes a refusal reason for a time answer (§ 6.2)? | **A `src/locales/` catalog sentence the app can override**, only for checks the app armed. | Refines 9.127.0's "the library never writes one"; the app still owns the words. |
| TQ8 | Does a read with `extra` and no `missing` (wider than asked) make the answer "not sure"? | **Yes by default**, and the T8 bench's false-"not sure" rate decides. A result that declares `queried` equal to the asked range (it filtered its own rows; a tool may say it will, with `filtersToAsked`) clears it. Whether to widen at all is app policy (a later `widen: 'refuse'`), never a tool's. | A count over a wider read answers a different question. |
| TQ9 | The end of a person's range: end of grain, or exact? | **End of grain**, recorded — a fixed law in v1; an `exact` switch only if a bench shows the need. | People mean "through 8:40"; Elasticsearch's `lte` rounding does the same. |
| TQ10 | Where does the zone come from? | **Per run** (`time.zone`), with `.time({ zone })` as an optional declared fallback; with neither, `run()` is refused. The stamp records `zoneSource: 'run' \| 'builder'`, and `resolve.ts` uses that zone for every part the person left zone-less. | A zone fixed at build time is wrong for a multi-user app, and the silent server zone is the most-cited failure in the research. |
| TQ11 | Add `s` to the look-back units? | **Only by opt-in.** One grammar, units per use: a look-back's default stays today's `mhdw`; a tool that takes seconds declares `units: 'smhdw'` (§ 7.1); an axis interval takes `smhdw`. No digit cap. | Adding `s` to the default widens `lookback` for every existing declarer whose backend may not take seconds — a behaviour change without opt-in (§ 12.1 row e). |
| TQ12 | Where does it export from? | **The main barrel**; no new subpath. | A subpath adds API reference routes to the site budget; the reader is small. |
| TQ13 | Is the resolved window served to the model? | **Yes, one registered sentence, on tools that declare a period**, naming each mention's window; its spellings are `derived-from-reading`, never evidence (§ 9.5). | Otherwise the model re-derives the window from words — the clock-tool anti-pattern; the lineage stops its echo passing the gate. |
| TQ14 | vizfootprint: where does the adapter live? | **In the host or a bridge package; no vizfootprint change until the owner says its refactor is done.** | vizfootprint is read-only for this work. |
| TQ15 | Add `temporality` to the axis now? | **Later**, when a tool mints a cumulative series. | `aggregate` covers today's tools. |
| TQ17 | Does a turn with no time words reuse the previous window? | **Yes, only through a recorded row** (`time-carried { fromTurn }`, named in the limits line) — a fixed law in v1; a `carry: 'off'` switch, falling back to the tool's `askOrAssume` rule, only if a need shows. | Follow-ups rarely repeat the window, and re-asking is a needless ask; a silent carry would be a hidden default. |
| TQ18 | A tool bound's edge when the tool does not declare one? | **`inclusive`**, and T5a requires the declaration on every new `bounds`/`object` form (only the sugar defaults). | Matches `periodVerdict`'s inclusive reading of what a tool covers and SQL `BETWEEN`; an exclusive backend given an inclusive bound loses at most one step, which § 9.2 would report as `missing`. |
| TQ19 | The drift threshold before a look-back is converted or recorded as shifted (§ 7.4)? | **The tool's `granularity`, else 1 minute.** | Below one step the tool cannot see the difference; a fixed minute keeps an undeclared tool honest after any real pause. |
| TQ20 | Several mentions and declared sources off: fill anything? | **No.** Record which mention each model value equals, if any. | Filling would be the library picking among the person's own windows. |
| TQ21 | `resume()` is passed a different `time`? | **Keep the frozen clock and record the passed value** (`clock-on-resume { passed, kept }`). | The paused turn's words were resolved against the frozen clock; refusing would punish an app that passes the current time on every call. |
| TQ22 | A range wider than a tool's `maxRange`: ask or refuse? | **Refuse** before dispatch, the reason naming `maxRange`. | Deterministic, and the same rule as a multi-day range to a `day`-only tool: splitting into several calls is the model's choice, not the library's. |
| TQ23 | How large is the v1 configuration? | **`.time({ zone?, reader?, policy?: { dateOrder, year } })` plus the tools' facts and the run's `time`.** Presentation, DST, the end edge, abbreviations, parts of day, mismatch, carry and widening are fixed laws (§ 11) until a bench shows one needs a switch. | About twenty switches were drafted; most had one careful value, and every switch is a place for a silent default. |
| TQ24 | Where does "the future is not readable" live? | **On the tool**: `period.direction: 'past' \| 'future' \| 'any'`, beside `retention`; absent, not checked. No global `future` policy. | Readability is a fact about the source (a log store holds no tomorrow); a global default fits an analysis agent and is wrong for a scheduling agent. |
| TQ25 | The gate's person-values fix: wait for T7, or land now? | **Land `fix/person-values-normalized` now** for the field bug; T7 retires its private table and keeps its cases. | The field bug is live today; T7 is several steps away. |
| TQ26 | A window set in a UI (a brush, a range picker)? | **A run input, `time.window`, recorded with `source: 'control'`**; it counts as the person's, like an answer, and as one mention for the fill rule. | It was not given in reply to a library ask, so filing it as `answered` would bend that word; one input serves panel, dashboard and chat. |
| TQ27 | **Superseded by TQ29 (owner decision, 2026-09-30).** The English reader: which readings are the person's words — a deny-list shrunk each review, or an allow-list grown from evidence? (added 2026-09-30, T6b sixth review round — decided for the library under the standing rule, not among the questions the owner answered above) | **An allow-list, in the reader**: a look-back from now and an explicit ISO instant or range with an offset or IANA zone are said; every other form it reads is confirmed with its zone (`TimeMention.confirm` → `confirmNeeded.form`). A form joins the list only when the paid bench shows it is read right. | Six review rounds each found the next spelling a deny-list missed (zones named in words, event anchors, open ends); an allow-list fails toward a confirmation, a deny-list toward a wrong window recorded as said. The price — a confirmation on every calendar word — is one answer; the zone is shown so the correction is one click. |
| TQ28 | **Superseded by TQ29 (owner decision, 2026-09-30).** The English reader: what may stand AROUND an allow-listed span — a list of banned words, or a position? (added 2026-09-30, T6b seventh review round — decided for the library under the standing rule) | **A position**: said only when the span ends its clause (only spaces and closing marks after it up to `.` `?` `!` `;`, a line break or the end — a comma is no clause end) and no bending word (a closed class: prepositions, negators, anchor participles) stands before it in its clause but the plain lead-in `in\|over\|for [the]` or a range's opener. `SPAN_OF` deleted; `LEFTOVER_WORDS` kept for naming and the other clauses. | Round 7 found fourteen event anchors, four exclusions, eight places and thirteen open ends a word list missed; what may FOLLOW a span has no end, its position does. The price — `errors in the last 2 hours on node 11` confirms — is one answer. |
| TQ29 | A time phrase typed in chat — may the library ever file its reading as the person's words? (added 2026-09-30, T6b eighth round — **the OWNER'S decision, "Always confirm"**; supersedes TQ27 and TQ28) | **Never.** The reader only PROPOSES: every reading of a chat message is offered through the time ask as a pre-filled, editable one-click confirmation naming its window AND its zone; only what the person picks or types in that form is theirs (`answered`, with a `time-answer` row: `confirmed` or `edited`). The law is the library's, for every reader (`rowsBuild.ts` · `timeReadingRows`). **Growth rule:** a form may later skip the click only when a registered, committed benchmark shows the reader always reads it right. | Seven review rounds each found the next English spelling a word list, an allow-list or a position rule misread and filed as said (half-read ranges, open ends, zones named in words, look-backs tied to an event, instants with an open end). A wrong window recorded as the person's words is the failure that matters; a click is the price. |
| TQ16 | The names: `.time()`, `TimeReader`, `TimeParts`, `TimeClock`, `ResolvedWindow`, `PeriodForm`, `wall-range`, `period-differs-from-asked`, `derived-from-reading` | **Keep the drafts** for T1–T3; rename freely before T5a ships. | Nothing is public until T3. |

---

## 15. Review record

One review, 2026-09-29, against af 9.127.0 (`c05834a1`), the host at `ef53e31`, the in-flight
`feat/dataset-time-axis` and read-only reads of vizfootprint. Verdict: right direction, not yet
universal or safe to build. It was applied in two revisions: the first applied M1–M9 and
reconstructed M10 from a copy cut off partway through it; the second read the **full review** and
applied M10 as written, M11, every SHOULD-FIX (S12–S23) and every NICE item (N24–N29). None is
rejected.

| # | Finding | Applied in |
|---|---|---|
| M1 | The edge law contradicted `periodVerdict` (inclusive) and vizfootprint's `IntervalClause` (inclusive, SQL `BETWEEN`; its "half-open" is a `null` side); the display showed `08:41` for "to 8:40" | § 3.2 (`TimeRange` no longer claims to equal `queried`), § 3.3 (a table, one row per boundary; `periodVerdict` stays inclusive and byte-identical), § 6.1, § 10.2, § 10.4 |
| M2 | The strategy seam was one layer too low: every language strategy would redo zone, DST, abbreviation and edge arithmetic | § 5.1 (`TimeParts`; a strategy is a tokenizer), § 3.1 (`resolve.ts`), § 5.3, § 5.4, § 11 (`partsOfDay` moved to the policy — since S14 a later switch); `abbreviations` removed from `TimeReadContext`, `dst` from `TimeCandidate.reading` (now a `dst-overlap` note) |
| M3 | `mismatch: 'refuse'` contradicted `Tool.askOrAssume`'s shipped law and blocked drill-downs and comparisons | § 7.3, § 9.3, § 11 (default `'record'`), § 12.2, TQ6 |
| M4 | One window per turn was assumed; binding a call to a mention was missing; carry-over unstated | § 5.6, § 7.3, TQ17, TQ20 |
| M5 | A frozen clock broke look-back exactness after a pause | § 4 (`dispatchedAt`), For the owner (since rewritten), § 7.4, § 9.2 (one `period-differs-from-asked { missing, extra }` replaces narrower/wider), TQ19 |
| M6 | The tool vocabulary modelled only the host's two families; `ctx.time.asked` had no wire form | § 7.1 (`PeriodForm`: bounds, joined, object, day, lookback; today's spellings as sugar; `_meta.agentfootprint.period`), § 7.5 (`_meta.agentfootprint.time`), § 3.1 (`wire.ts`) |
| M7 | T1 was not byte-identical and its exceptions were incomplete | § 12.1 (rows a–e; one more found while applying this: `T24:00` accepted by `Date.parse` today), § 3.1 (two instant profiles, per-use units, no digit cap), TQ11 (`s` is opt-in) |
| M8 | Library-derived time spellings leaked into "the person's words" | § 9.5 (`said` vs `derived-from-reading`, folded like `argument-assumed`), § 12.2 Fold and Serve, TQ13 |
| M9 | An LLM-backed reader laundered a model claim | § 5.5 (`kind: 'rule' \| 'model'`; a model reading is confirmed or "not sure"; replay never re-runs a reader), § 5.2, § 6.1, TQ4 |
| M10 | § 8's naive-axis claim was wrong: the in-flight `DatasetTimeAxis.zone` reads a zone-less `iso` axis as "(or are UTC)", and `timeAxisIssues` never looks at values | § 8: T2 adds a value check in `normaliseInstants` (flagged as `naive-values`, or refused by the app's choice; never read as UTC); the fall-back overlap rule (row order, else `dst-ambiguous`; `dst-gap`); `normaliseInstants` is a read-side view, stored bytes unchanged; T2's tests. **Corrected from the reconstruction**, which said `timeAxisIssues` "refuses only a `zone` on an epoch unit" (it also judges keys and the zone's validity — the point is that it never sees a value) and lacked the overlap rule and the read-side clause |
| M11 | The default reader silently armed word reading | § 5.2, § 11 (`reader` has no default; no reader → no `time-reading` rows, no word-driven asks), § 12.2 Arm |
| S12 | `future` and `abbreviationMismatch` defaults fit one app | § 7.1 (`direction` is a tool fact beside `retention`), § 5.1, § 6.2, § 6.3, § 9.1, § 11 (no global `future`; `abbreviationMismatch: 'ask'` with both readings, citing `host:be-server/timeContext.ts` · `zoneMismatch`; the `year` reason made universal; the locale from the reader, locale-neutral with none), TQ24; research.md lesson 4 |
| S13 | Two zones with unclear precedence; one required in the wrong place; resume with a new `time` unstated | § 4 (`TimeClock { now, nowSource, zone, zoneSource }`; per-run zone, builder fallback, refused with neither; `resolve.ts` uses the stamp's zone — `TimeReadContext` has held no zone since M2; `clock-on-resume`), TQ10, TQ21 |
| S14 | About twenty switches for v1 | § 11 (v1: `.time({ zone?, reader?, policy?: { dateOrder, year } })` + tool facts; the rest are fixed laws with the switch each would add; `checks.retention` dropped as a duplicate; `widen` moved to app policy and the tool declares `filtersToAsked`), § 3.3, § 5.6, § 7.2, § 7.3, TQ6, TQ8, TQ9, TQ17, TQ23 |
| S15 | `clock-skew` measured latency; `clocks-differ` flagged spellings | § 9 (skew cut; `clocks-differ` limited to declared wall-clock zones, a label only), § 10.2, § 12.2, T8 |
| S16 | Retention and `maxRange` unspecified at the edges | § 7.2 and § 9.4 (partial overlap dispatches, `held` decides; only a wholly older range is refused), § 6.2; `maxRange` → refuse (TQ22) |
| S17 | The steps were not small and the order had gaps | § 13 (T1 → T2 → T3 → T6a → T4 → T5a → T5b → T6b → T7 → T8; T9 split per consumer repo with a floor each; the paid benches at T6b), TQ25 (the gate fix lands now, T7 retires it) |
| S18 | The panel's "time range as a control" bent the word `answered` | § 4 (run input `time.window`, `source: 'control'`), § 3.2, § 5.6, § 7.3, § 9.5, § 10.3, § 10.5, TQ26 |
| S19 | The metrics mapping conflated presets with ask choices | § 10.5 (presets stay app configuration; only absolute range, max range and direction come from the tool; the default `windowTime` has no `maxRangeHours`) |
| S20 | The vizfootprint contract overreached | § 10.4 (`SeriesGrain` stays a caption, "never parsed (R12)" — computing on it is a future vizfootprint decision; the bucketing-zone gap in `viz:src/data/bins.ts` named) |
| S21 | Two range spellings had no owner | § 3.1 and § 3.3 (`range.ts` · `parseRange` / `spellRange`), T1 |
| S22 | The reader's input set was not tied to its owner | § 5.2 (`lib/saidByPerson.ts` · `saidByPerson`), T6a |
| S23 | Stale counts; the owner summary's wall-clock claim | § 12.1, § 13 ("every byte reference"); § 4 (two recorded wall-clock reads; the existing operational clocks named out of scope); For the owner rewritten |
| N24 | An owner quote pointed at one partner app | § 1.1 paraphrased |
| N25 | chrono-node's stated flaw was arguably correct behaviour | TQ3; research.md (first parse wins, ambiguity hidden) |
| N26 | The English reader's v1 set was too wide | § 5.3 (a v1 column; parts of day, night words and "last week" later), T6b |
| N27 | "Re-derive from the stamp" fails across reader or tzdata updates | § 4, § 5.1 (`TimeReader.version`), § 12.2 Record, T6a |
| N28 | `InputField.format` on a non-string; T11 in the plan | § 6.1, T4; T11 dropped (§ 9 says why) |
| N29 | "The x domain is `period.queried`" held only for one-call datasets | § 8, § 10.3, § 10.4 |
