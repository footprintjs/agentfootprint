---
title: LlmRouter
---

# Interface: LlmRouter

Defined in: [src/patterns/LlmRouter.ts:58](https://github.com/footprintjs/agentfootprint/blob/main/src/patterns/LlmRouter.ts#L58)

A typed routing strategy with bounded observation-only history.

## Extends

- [`RoutingStrategy`](/docs/api/interfaces/RoutingStrategy)

## Properties

### id

> `readonly` **id**: `string`

Defined in: [src/patterns/LlmRouter.ts:59](https://github.com/footprintjs/agentfootprint/blob/main/src/patterns/LlmRouter.ts#L59)

***

### step

> `readonly` **step**: [`Runner`](/docs/api/interfaces/Runner)\<\{ `message`: `string`; \}, [`RoutingDecision`](/docs/api/interfaces/RoutingDecision)\>

Defined in: [src/patterns/LlmRouter.ts:61](https://github.com/footprintjs/agentfootprint/blob/main/src/patterns/LlmRouter.ts#L61)

#### Overrides

[`RoutingStrategy`](/docs/api/interfaces/RoutingStrategy).[`step`](/docs/api/interfaces/RoutingStrategy#step)

***

### systemPrompt

> `readonly` **systemPrompt**: `string`

Defined in: [src/patterns/LlmRouter.ts:60](https://github.com/footprintjs/agentfootprint/blob/main/src/patterns/LlmRouter.ts#L60)

## Methods

### decisionFor()

> **decisionFor**(`message`): [`RoutingDecision`](/docs/api/interfaces/RoutingDecision) \| `undefined`

Defined in: [src/patterns/LlmRouter.ts:65](https://github.com/footprintjs/agentfootprint/blob/main/src/patterns/LlmRouter.ts#L65)

Most recent observed decision for this text; not a run or invocation identity.

#### Parameters

##### message

`string`

#### Returns

[`RoutingDecision`](/docs/api/interfaces/RoutingDecision) \| `undefined`

***

### decisions()

> **decisions**(): readonly [`RoutingDecision`](/docs/api/interfaces/RoutingDecision)[]

Defined in: [src/patterns/LlmRouter.ts:63](https://github.com/footprintjs/agentfootprint/blob/main/src/patterns/LlmRouter.ts#L63)

Detached recent decisions, oldest first. Never consulted by dispatch.

#### Returns

readonly [`RoutingDecision`](/docs/api/interfaces/RoutingDecision)[]
