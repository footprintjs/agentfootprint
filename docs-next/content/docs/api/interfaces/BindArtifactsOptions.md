---
title: BindArtifactsOptions
---

# Interface: BindArtifactsOptions

Defined in: [src/artifacts/capability.ts:114](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/capability.ts#L114)

What `bindArtifacts` needs beyond the store and the scope.

## Properties

### onEvent?

> `readonly` `optional` **onEvent?**: [`ArtifactEventSink`](/docs/api/type-aliases/ArtifactEventSink)

Defined in: [src/artifacts/capability.ts:122](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/capability.ts#L122)

Fact sink. Absent = silent binding (raw store semantics, no record).

***

### origin?

> `readonly` `optional` **origin?**: [`ArtifactOrigin`](/docs/api/interfaces/ArtifactOrigin)

Defined in: [src/artifacts/capability.ts:120](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/capability.ts#L120)

Stamped onto every mint — the run's own facts, absent when unknown. A
 caller-supplied `origin` is dropped either way: with none here, a mint
 carries no origin at all.

***

### registerPointerCleanup?

> `readonly` `optional` **registerPointerCleanup?**: `RegisterPointerCleanup`

Defined in: [src/artifacts/capability.ts:116](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/capability.ts#L116)

Register owner-scoped cleanup before exposing a newly minted session pointer.
