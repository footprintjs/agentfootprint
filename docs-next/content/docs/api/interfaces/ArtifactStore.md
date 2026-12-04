---
title: ArtifactStore
---

# Interface: ArtifactStore

Defined in: [src/artifacts/types.ts:243](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/types.ts#L243)

The port — five verbs, scope first, vendor-neutral, plus two optional
streaming members. Adapters are the vendor layer; every backend
(in-process, on-disk, embedded database, remote object storage) implements
exactly this.

## Extended by

- [`InMemoryArtifacts`](/docs/api/interfaces/InMemoryArtifacts)
- [`SqliteArtifacts`](/docs/api/interfaces/SqliteArtifacts)

## Properties

### supportsPointers?

> `readonly` `optional` **supportsPointers?**: `true`

Defined in: [src/artifacts/types.ts:245](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/types.ts#L245)

Supports distinct pointer tickets and preserves descriptors across all metadata reads.

## Methods

### delete()

> **delete**(`scope`, `ref`): `Promise`\<`void`\>

Defined in: [src/artifacts/types.ts:269](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/types.ts#L269)

Remove one artifact. No-op when it does not exist — deleting an absence
 is not an error, it is agreement.

#### Parameters

##### scope

`MemoryIdentity`

##### ref

`string`

#### Returns

`Promise`\<`void`\>

***

### get()

> **get**(`scope`, `ref`): `Promise`\<[`ArtifactRecord`](/docs/api/interfaces/ArtifactRecord) \| `null`\>

Defined in: [src/artifacts/types.ts:265](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/types.ts#L265)

The ticket and the payload. `null` for missing-or-expired. When the meta
carries a `digest`, the payload is re-verified here — a mismatch throws
[ArtifactIntegrityError](/docs/api/classes/ArtifactIntegrityError), never returns corrupt bytes as if whole.

#### Parameters

##### scope

`MemoryIdentity`

##### ref

`string`

#### Returns

`Promise`\<[`ArtifactRecord`](/docs/api/interfaces/ArtifactRecord) \| `null`\>

***

### getStream()?

> `optional` **getStream**(`scope`, `ref`): `Promise`\<[`ArtifactStreamRecord`](/docs/api/interfaces/ArtifactStreamRecord) \| `null`\>

Defined in: [src/artifacts/types.ts:300](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/types.ts#L300)

OPTIONAL — read a payload as a stream of its canonical bytes. `null` for
missing-or-expired, exactly like `get`. Absent on stores that would have
to read the payload whole to answer; detect with
`canGetArtifactStream(store)`.

A `digest` on the meta is NOT re-verified here — verification needs the
whole payload, which is the thing this member exists to avoid. `get`
remains the verifying read, and the difference is stated rather than
silently traded.

#### Parameters

##### scope

`MemoryIdentity`

##### ref

`string`

#### Returns

`Promise`\<[`ArtifactStreamRecord`](/docs/api/interfaces/ArtifactStreamRecord) \| `null`\>

***

### head()

> **head**(`scope`, `ref`): `Promise`\<[`ArtifactMeta`](/docs/api/interfaces/ArtifactMeta) \| `null`\>

Defined in: [src/artifacts/types.ts:258](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/types.ts#L258)

The ticket without the payload — the render-by-ref decision. `null` for
missing-or-expired (the deliberate ambiguity; both mean "no data").

#### Parameters

##### scope

`MemoryIdentity`

##### ref

`string`

#### Returns

`Promise`\<[`ArtifactMeta`](/docs/api/interfaces/ArtifactMeta) \| `null`\>

***

### list()

> **list**(`scope`, `options?`): `Promise`\<[`ArtifactListResult`](/docs/api/interfaces/ArtifactListResult)\>

Defined in: [src/artifacts/types.ts:272](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/types.ts#L272)

Page through this scope's tickets, newest first.

#### Parameters

##### scope

`MemoryIdentity`

##### options?

[`ArtifactListOptions`](/docs/api/interfaces/ArtifactListOptions)

#### Returns

`Promise`\<[`ArtifactListResult`](/docs/api/interfaces/ArtifactListResult)\>

***

### put()

> **put**(`scope`, `input`): `Promise`\<[`ArtifactPutResult`](/docs/api/interfaces/ArtifactPutResult)\>

Defined in: [src/artifacts/types.ts:252](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/types.ts#L252)

Store a payload; mint and return the ticket. Validates the input (a
malformed put is refused by name), validates `parentRefs` resolve in the
SAME scope, measures, optionally digests, stamps `expiresAt` from the
store's retention — and reports what retention swept to make room.

#### Parameters

##### scope

`MemoryIdentity`

##### input

[`PutArtifactInput`](/docs/api/interfaces/PutArtifactInput)

#### Returns

`Promise`\<[`ArtifactPutResult`](/docs/api/interfaces/ArtifactPutResult)\>

***

### putStream()?

> `optional` **putStream**(`scope`, `input`, `body`): `Promise`\<[`ArtifactPutResult`](/docs/api/interfaces/ArtifactPutResult)\>

Defined in: [src/artifacts/types.ts:283](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/types.ts#L283)

OPTIONAL — store a payload the caller streams, without either side
holding it whole. Absent on stores that cannot honor that promise; detect
with `canPutArtifactStream(store)` before calling.

The stream is consumed exactly once. Everything else is `put`'s law:
`parentRefs` are proven first, retention plans against the DECLARED
`bytes`, and the sweep rides the result.

#### Parameters

##### scope

`MemoryIdentity`

##### input

[`ArtifactStreamPutInput`](/docs/api/interfaces/ArtifactStreamPutInput)

##### body

`ReadableStream`\<`Uint8Array`\>

#### Returns

`Promise`\<[`ArtifactPutResult`](/docs/api/interfaces/ArtifactPutResult)\>

***

### scopeBudget()?

> `optional` **scopeBudget**(`scope`): `Promise`\<[`ArtifactScopeBudget`](/docs/api/interfaces/ArtifactScopeBudget) \| `null`\>

Defined in: [src/artifacts/types.ts:308](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/types.ts#L308)

OPTIONAL — the budget `put` enforces in `scope`: the most bytes and the
most artifacts the scope may hold. `null` when neither binds. A statement
of the store's retention, never a reservation: other writers may still
fill the scope, and a put may still evict older artifacts to make room.

#### Parameters

##### scope

`MemoryIdentity`

#### Returns

`Promise`\<[`ArtifactScopeBudget`](/docs/api/interfaces/ArtifactScopeBudget) \| `null`\>
