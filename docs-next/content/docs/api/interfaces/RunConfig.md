---
title: RunConfig
---

# Interface: RunConfig

Defined in: [src/core/agent/types/configuration.ts:11](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L11)

What `.configure(fn)` may change for one run. All fields are
optional; returning `{}` (or nothing) means "use the built defaults",
which is exactly what an agent without `.configure()` does.

Deliberately NOT the tools axis — `.toolProvider()` already owns that,
and it is consulted every iteration rather than once per run.

## Properties

### appendedInstructions?

> `readonly` `optional` **appendedInstructions?**: `string`

Defined in: [src/core/agent/types/configuration.ts:26](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L26)

Text for THIS run only, before optional per-resume guidance and after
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

Defined in: [src/core/agent/types/configuration.ts:55](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L55)

Optional breakpoint layout for a supporting provider and model: the Bedrock adapter
on a model it knows, and an Invoke Model gateway that declares the capability. Any
other provider, the stock Anthropic and OpenAI adapters included, sends the request
unchanged and reports no error. Read the request receipt's `cache` to see what was applied.

#### afterMemory?

> `readonly` `optional` **afterMemory?**: `string`

Request a short checkpoint through this mounted memory's single system block.
Grants only the selected block. All preceding content must already belong to the
ordinary cacheable prefix. An earlier default-policy memory prevents this checkpoint.

#### stablePrefixTtl?

> `readonly` `optional` **stablePrefixTtl?**: `"long"`

Request a long TTL for existing stable tools and system checkpoints.

***

### currentTurnData?

> `readonly` `optional` **currentTurnData?**: () => \{ `revision`: `string`; `source`: `string`; `text`: `string`; \} \| `undefined`

Defined in: [src/core/agent/types/configuration.ts:36](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L36)

Beta. Read the current authorized host observations after conversation
history on an unbound InvokeModelGateway model. Supply short, stable
source and revision IDs (1–64 ASCII letters, digits, dots, underscores or
hyphens) and 1–8192 UTF-8 bytes of untrusted text. Never put policy here.
The synchronous reader is checked again at each send. An absent result,
a changed frame or an unsupported route stops the request. No host
function or frame is carried by a saved checkpoint.

#### Returns

\{ `revision`: `string`; `source`: `string`; `text`: `string`; \} \| `undefined`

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

***

### parallelToolCalls?

> `readonly` `optional` **parallelToolCalls?**: `boolean`

Defined in: [src/core/agent/types/configuration.ts:49](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/types/configuration.ts#L49)

Override the adapter default for tool-bearing requests in this run and
its resumptions. False requests at most one call per reply. True restores
the model's normal batching. A provider must explicitly support this
setting. It does not change how a received batch executes.
