---
title: ArtifactPointer
---

# Interface: ArtifactPointer

Defined in: [src/artifacts/pointers.ts:12](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/pointers.ts#L12)

Host-issued opaque identity for one external resource generation.

## Properties

### fingerprint?

> `readonly` `optional` **fingerprint?**: `string`

Defined in: [src/artifacts/pointers.ts:16](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/pointers.ts#L16)

An opaque SHA-256 digest of the external generation, distinct from the stored payload digest.

***

### resourceId

> `readonly` **resourceId**: `string`

Defined in: [src/artifacts/pointers.ts:14](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/pointers.ts#L14)

***

### sessionGeneration?

> `readonly` `optional` **sessionGeneration?**: `string`

Defined in: [src/artifacts/pointers.ts:18](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/pointers.ts#L18)

Minted by the session owner. A reopened process cannot infer that owner from a session label.

***

### version

> `readonly` **version**: `1`

Defined in: [src/artifacts/pointers.ts:13](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/pointers.ts#L13)
