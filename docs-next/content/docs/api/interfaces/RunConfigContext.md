---
title: RunConfigContext
---

# Interface: RunConfigContext

Defined in: [src/core/agent/types/configuration.ts:30](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L30)

What a `.configure(fn)` resolver is given.

## Properties

### defaults

> `readonly` **defaults**: `object`

Defined in: [src/core/agent/types/configuration.ts:38](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L38)

What the agent was BUILT with, so a resolver can decide relative to it.

#### instructions

> `readonly` **instructions**: `string`

#### model

> `readonly` **model**: `string`

***

### identity?

> `readonly` `optional` **identity?**: `MemoryIdentity`

Defined in: [src/core/agent/types/configuration.ts:34](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L34)

The memory identity passed to `run({ identity })`, when there was one.

***

### message

> `readonly` **message**: `string`

Defined in: [src/core/agent/types/configuration.ts:32](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L32)

The message this run was started with.

***

### runId

> `readonly` **runId**: `string`

Defined in: [src/core/agent/types/configuration.ts:36](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L36)

This run's id — the same one that stamps every typed event's `meta.runId`.
