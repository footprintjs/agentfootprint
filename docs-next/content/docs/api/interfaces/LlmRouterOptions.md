---
title: LlmRouterOptions
---

# Interface: LlmRouterOptions

Defined in: [src/patterns/LlmRouter.ts:32](https://github.com/footprintjs/agentfootprint/blob/main/src/patterns/LlmRouter.ts#L32)

## Properties

### agents

> `readonly` **agents**: readonly [`RouterAgent`](/docs/api/interfaces/RouterAgent)[]

Defined in: [src/patterns/LlmRouter.ts:38](https://github.com/footprintjs/agentfootprint/blob/main/src/patterns/LlmRouter.ts#L38)

The roster. Two or more agents; ids must be unique.

***

### id?

> `readonly` `optional` **id?**: `string`

Defined in: [src/patterns/LlmRouter.ts:52](https://github.com/footprintjs/agentfootprint/blob/main/src/patterns/LlmRouter.ts#L52)

Stable id used in events + stage ids. Default `'router'`.

***

### instruction?

> `readonly` `optional` **instruction?**: `string`

Defined in: [src/patterns/LlmRouter.ts:44](https://github.com/footprintjs/agentfootprint/blob/main/src/patterns/LlmRouter.ts#L44)

Extra authored framing, placed before the roster ("Prefer billing for
anything money-shaped"). Your words, trusted — unlike descriptions,
which ride as data.

***

### model

> `readonly` **model**: `string`

Defined in: [src/patterns/LlmRouter.ts:36](https://github.com/footprintjs/agentfootprint/blob/main/src/patterns/LlmRouter.ts#L36)

Model to ask.

***

### name?

> `readonly` `optional` **name?**: `string`

Defined in: [src/patterns/LlmRouter.ts:54](https://github.com/footprintjs/agentfootprint/blob/main/src/patterns/LlmRouter.ts#L54)

Display name. Default `'Router'`.

***

### provider

> `readonly` **provider**: [`LLMProvider`](/docs/api/interfaces/LLMProvider)

Defined in: [src/patterns/LlmRouter.ts:34](https://github.com/footprintjs/agentfootprint/blob/main/src/patterns/LlmRouter.ts#L34)

The LLM that makes the decision.

***

### temperature?

> `readonly` `optional` **temperature?**: `number`

Defined in: [src/patterns/LlmRouter.ts:50](https://github.com/footprintjs/agentfootprint/blob/main/src/patterns/LlmRouter.ts#L50)

Sampling temperature for the routing call. Defaults to `0` — routing
is a classification, and the same message should reach the same
specialist twice running.
