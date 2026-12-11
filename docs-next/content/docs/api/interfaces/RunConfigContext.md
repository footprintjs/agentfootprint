---
title: RunConfigContext
---

# Interface: RunConfigContext

Defined in: [src/core/agent/types/configuration.ts:37](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L37)

What a `.configure(fn)` resolver is given.

## Properties

### defaults

> `readonly` **defaults**: `object`

Defined in: [src/core/agent/types/configuration.ts:45](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L45)

What the agent was BUILT with, so a resolver can decide relative to it.

#### instructions

> `readonly` **instructions**: `string`

#### model

> `readonly` **model**: `string`

***

### identity?

> `readonly` `optional` **identity?**: `MemoryIdentity`

Defined in: [src/core/agent/types/configuration.ts:41](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L41)

The memory identity passed to `run({ identity })`, when there was one.

***

### message

> `readonly` **message**: `string`

Defined in: [src/core/agent/types/configuration.ts:39](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L39)

The message this run was started with.

***

### runId

> `readonly` **runId**: `string`

Defined in: [src/core/agent/types/configuration.ts:43](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L43)

This run's id — the same one that stamps every typed event's `meta.runId`.
