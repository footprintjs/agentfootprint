---
title: RunConfig
---

# Interface: RunConfig

Defined in: [src/core/agent/types/configuration.ts:11](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L11)

What `.configure(fn)` may change for one run. Both fields are
optional; returning `{}` (or nothing) means "use the built defaults",
which is exactly what an agent without `.configure()` does.

Deliberately NOT the tools axis — `.toolProvider()` already owns that,
and it is consulted every iteration rather than once per run.

## Properties

### appendedInstructions?

> `readonly` `optional` **appendedInstructions?**: `string`

Defined in: [src/core/agent/types/configuration.ts:26](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L26)

Text for THIS run only, placed at the END of the system prompt — after
the base prompt and every injected piece. Use it for what changes from
one run to the next but not within a run (the request being answered, a
routing decision, the viewer's state): the stable text in front of it
stays cached across runs, and the run's own calls still reuse the whole
prompt through the conversation breakpoint. Putting such text in
`instructions` instead puts it at the FRONT, so every run rewrites the
whole prompt.

***

### cacheLayout?

> `readonly` `optional` **cacheLayout?**: `object`

Defined in: [src/core/agent/types/configuration.ts:28](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L28)

Optional breakpoint layout for a supporting provider and model.

#### afterMemory?

> `readonly` `optional` **afterMemory?**: `string`

Request a short checkpoint through this mounted memory's single system block.
Selecting the second of two eligible memories also covers the first memory and
every intervening byte. A forbidden or unrecognized piece prevents the extra checkpoint.

#### stablePrefixTtl?

> `readonly` `optional` **stablePrefixTtl?**: `"long"`

Request a long TTL for existing stable tools and system checkpoints.

***

### instructions?

> `readonly` `optional` **instructions?**: `string`

Defined in: [src/core/agent/types/configuration.ts:15](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L15)

Replaces the base system prompt set by `.system(...)` for this run.

***

### model?

> `readonly` `optional` **model?**: `string`

Defined in: [src/core/agent/types/configuration.ts:13](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L13)

Model id for every LLM call in this run.
