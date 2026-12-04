---
title: ToolArtifacts
---

# Interface: ToolArtifacts

Defined in: [src/artifacts/capability.ts:56](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/capability.ts#L56)

The capability on `ctx.artifacts` — the store's five verbs with the scope
already answered.

## Methods

### delete()

> **delete**(`ref`): `Promise`\<`void`\>

Defined in: [src/artifacts/capability.ts:64](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/capability.ts#L64)

Remove one artifact this scope holds.

#### Parameters

##### ref

`string`

#### Returns

`Promise`\<`void`\>

***

### get()

> **get**(`ref`): `Promise`\<[`ArtifactRecord`](/docs/api/interfaces/ArtifactRecord) \| `null`\>

Defined in: [src/artifacts/capability.ts:62](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/capability.ts#L62)

Ticket + payload. `null` for missing-or-expired; a digest mismatch throws.

#### Parameters

##### ref

`string`

#### Returns

`Promise`\<[`ArtifactRecord`](/docs/api/interfaces/ArtifactRecord) \| `null`\>

***

### head()

> **head**(`ref`): `Promise`\<[`ArtifactMeta`](/docs/api/interfaces/ArtifactMeta) \| `null`\>

Defined in: [src/artifacts/capability.ts:60](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/capability.ts#L60)

The ticket without the payload. `null` for missing-or-expired.

#### Parameters

##### ref

`string`

#### Returns

`Promise`\<[`ArtifactMeta`](/docs/api/interfaces/ArtifactMeta) \| `null`\>

***

### list()

> **list**(`options?`): `Promise`\<[`ArtifactListResult`](/docs/api/interfaces/ArtifactListResult)\>

Defined in: [src/artifacts/capability.ts:66](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/capability.ts#L66)

Page through this scope's tickets, newest first.

#### Parameters

##### options?

[`ArtifactListOptions`](/docs/api/interfaces/ArtifactListOptions)

#### Returns

`Promise`\<[`ArtifactListResult`](/docs/api/interfaces/ArtifactListResult)\>

***

### put()

> **put**(`input`): `Promise`\<[`ArtifactMeta`](/docs/api/interfaces/ArtifactMeta)\>

Defined in: [src/artifacts/capability.ts:58](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/capability.ts#L58)

Store a payload under this run's scope; returns the claim ticket.

#### Parameters

##### input

[`ToolArtifactPutInput`](/docs/api/type-aliases/ToolArtifactPutInput)

#### Returns

`Promise`\<[`ArtifactMeta`](/docs/api/interfaces/ArtifactMeta)\>
