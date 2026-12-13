---
title: RunConfigContext
---

# Interface: RunConfigContext

Defined in: [src/core/agent/types/configuration.ts:48](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L48)

What a `.configure(fn)` resolver is given.

## Properties

### defaults

> `readonly` **defaults**: `object`

Defined in: [src/core/agent/types/configuration.ts:56](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L56)

What the agent was BUILT with, so a resolver can decide relative to it.

#### instructions

> `readonly` **instructions**: `string`

#### model

> `readonly` **model**: `string`

***

### identity?

> `readonly` `optional` **identity?**: `MemoryIdentity`

Defined in: [src/core/agent/types/configuration.ts:52](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L52)

The memory identity passed to `run({ identity })`, when there was one.

***

### message

> `readonly` **message**: `string`

Defined in: [src/core/agent/types/configuration.ts:50](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L50)

The message this run was started with.

***

### runId

> `readonly` **runId**: `string`

Defined in: [src/core/agent/types/configuration.ts:54](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L54)

This run's id — the same one that stamps every typed event's `meta.runId`.
