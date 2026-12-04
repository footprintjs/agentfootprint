---
title: PointerLiveness
---

# Type Alias: PointerLiveness

> **PointerLiveness** = (`request`) => [`PointerObservation`](/docs/api/type-aliases/PointerObservation) \| `Promise`\<[`PointerObservation`](/docs/api/type-aliases/PointerObservation)\>

Defined in: [src/artifacts/pointers.ts:26](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/pointers.ts#L26)

Observe the exact resource generation in the requesting artifact scope.

## Parameters

### request

#### pointer

[`ArtifactPointer`](/docs/api/interfaces/ArtifactPointer)

#### ref

`string`

#### scope

[`ArtifactScope`](/docs/api/type-aliases/ArtifactScope)

#### signal

`AbortSignal`

## Returns

[`PointerObservation`](/docs/api/type-aliases/PointerObservation) \| `Promise`\<[`PointerObservation`](/docs/api/type-aliases/PointerObservation)\>
