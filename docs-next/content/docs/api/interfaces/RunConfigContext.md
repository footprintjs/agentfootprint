---
title: RunConfigContext
---

# Interface: RunConfigContext

Defined in: [src/core/agent/types/configuration.ts:64](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L64)

What a `.configure(fn)` resolver is given.

## Properties

### defaults

> `readonly` **defaults**: `object`

Defined in: [src/core/agent/types/configuration.ts:72](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L72)

What the agent was BUILT with, so a resolver can decide relative to it.

#### instructions

> `readonly` **instructions**: `string`

#### model

> `readonly` **model**: `string`

***

### identity?

> `readonly` `optional` **identity?**: `MemoryIdentity`

Defined in: [src/core/agent/types/configuration.ts:68](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L68)

The memory identity passed to `run({ identity })`, when there was one.

***

### message

> `readonly` **message**: `string`

Defined in: [src/core/agent/types/configuration.ts:66](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L66)

The message this run was started with.

***

### runId

> `readonly` **runId**: `string`

Defined in: [src/core/agent/types/configuration.ts:70](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L70)

This run's id — the same one that stamps every typed event's `meta.runId`.
