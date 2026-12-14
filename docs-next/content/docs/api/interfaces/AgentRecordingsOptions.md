---
title: AgentRecordingsOptions
---

# Interface: AgentRecordingsOptions

Defined in: [src/core/agent/types/artifacts.ts:75](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/artifacts.ts#L75)

The object form of [AgentArtifactsOptions.recordings](/docs/api/interfaces/AgentArtifactsOptions#recordings).

## Properties

### accountEvidence?

> `readonly` `optional` **accountEvidence?**: `boolean`

Defined in: [src/core/agent/types/artifacts.ts:103](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/artifacts.ts#L103)

Capture explanation facts incrementally for eligible runs. Parts layout
only. Uses a v3 index and requires a store that retains SHA-256 digests.
Default false. Unsupported captures use the ordinary whole read.

***

### label?

> `readonly` `optional` **label?**: `string`

Defined in: [src/core/agent/types/artifacts.ts:84](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/artifacts.ts#L84)

The label every minted recording carries, verbatim.

Absent, each is labelled `run <runId>`. A static label repeats across runs
on purpose — what distinguishes two recordings is the ref and
`origin.runId`, and a library that decorated your label to make it unique
would be overruling the name you chose.

***

### layout?

> `readonly` `optional` **layout?**: `"whole"` \| `"parts"`

Defined in: [src/core/agent/types/artifacts.ts:149](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/artifacts.ts#L149)

How the recording is stored. Default `'whole'`: one `recording/run`
artifact, exactly as before.

`'parts'` stores an index (`recording/run-index`), the base part (the
recording without its subflow results) and invocation parts of about 1 MiB
(`recording/run-part`), all in the run's scope. A reader then opens the
index and reads only the part it needs: `openSavedRecording` (from
`agentfootprint/observe`) reads both layouts. With `packed`, each part is
packed on its own. Every part is written first and the index last; the
receipt names the index. A filing that cannot finish deletes what it wrote,
writes no index and lands as `agentfootprint.artifacts.refused`.

The cost, stated: N + 2 awaited store writes on the way out of `run()` (N
invocation parts, the base part, the index) instead of one, and as many
artifacts against the scope's count budget. A small run takes three
artifacts instead of one, so a scope that keeps 256 artifacts holds about 85
small recordings instead of 256, before anything else it stores.

A store that states its budget (`ArtifactStore.scopeBudget`; every in-tree
adapter does) lets the writer refuse BEFORE the first put when the parts
and the index together exceed the scope's byte or count budget: no put, no
sweep. That proves the recording fits an EMPTY scope, as the whole layout's
up-front refusal does; filing may still evict older artifacts to make room,
as a whole recording does. A store that states no budget keeps the plain
behaviour: each put is judged alone, so a recording whose parts each fit but
together do not can evict the scope's other artifacts before the writer
stops (a 100 KB scope holding a 60 KB dataset, and six 20 KB parts, ends
empty).

Also stated: two runs filing into one scope at once can evict each other's
parts (the reader then reports `part-missing` for exactly those, and the
eviction shows on the OTHER run's record as `artifacts.expired`). Filing
takes no cancel signal. A process that dies between puts leaves parts with
no index: no reader can address them, but they count against the scope
until retention removes them.

***

### onCauseReady?

> `readonly` `optional` **onCauseReady?**: (`input`) => `void` \| `Promise`\<`void`\>

Defined in: [src/core/agent/types/artifacts.ts:111](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/artifacts.ts#L111)

Host hook after a complete parts filing. Requires writeProvenance
'reads-prefix' for a usable root. Call indexRecordedCause inside this
awaited hook and keep the resulting receipt with the authorized recording.
Ineligible records (including redaction, dropped events or missing
digest) skip this hook. Its failure never changes the recorded answer.

#### Parameters

##### input

`RecordedCauseInput`

#### Returns

`void` \| `Promise`\<`void`\>

***

### packed?

> `readonly` `optional` **packed?**: `boolean`

Defined in: [src/core/agent/types/artifacts.ts:97](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/artifacts.ts#L97)

Mint the recording PACKED: every value it holds in more than one place is
written once (`packRecording`, format `agentfootprint.recording.packed.v1`).
Default `false` — the plain `{ snapshot, events, structure }` text.

A plain recording repeats the conversation once per place that saw it, so
it grows with the square of the iteration count; measured with 1,000-row
tool results, 808 MB at 40 iterations, and past JSON's string limit before
80. Packed, the same runs are a few MB and grow linearly. A reader expands
it with `unpackRecording` (from `agentfootprint/observe`), which also reads
a plain recording unchanged — adopt the reader first, then pack.

***

### trustBoundaries?

> `readonly` `optional` **trustBoundaries?**: () => `TrustBoundaryRecorder`

Defined in: [src/core/agent/types/artifacts.ts:156](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/artifacts.ts#L156)

Create a fresh recorder for each invocation, typically with
`trustBoundaryRecorder` from `agentfootprint/observe`. Its snapshot contains
only the invocation's own typed facts. A resumed run captures its own leg.
Omit to leave trust capture off.

#### Returns

`TrustBoundaryRecorder`
