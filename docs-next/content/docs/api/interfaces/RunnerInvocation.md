---
title: RunnerInvocation<T>
---

# Interface: RunnerInvocation\<T\>

Defined in: [src/core/runnerExecution.ts:47](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runnerExecution.ts#L47)

## Type Parameters

### T

`T`

## Properties

### previous

> `readonly` **previous**: [`RunnerSelection`](/docs/api/interfaces/RunnerSelection)\<`T`\> \| `undefined`

Defined in: [src/core/runnerExecution.ts:52](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runnerExecution.ts#L52)

***

### run

> `readonly` **run**: `OwnedRun`

Defined in: [src/core/runnerExecution.ts:49](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runnerExecution.ts#L49)

***

### value

> `readonly` **value**: `T`

Defined in: [src/core/runnerExecution.ts:48](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runnerExecution.ts#L48)

***

### view

> `readonly` **view**: `RunView`

Defined in: [src/core/runnerExecution.ts:51](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runnerExecution.ts#L51)

Captured for this admission; never follows a later active/latest selection.

## Methods

### context()

> **context**(): [`RunContext`](/docs/api/interfaces/RunContext)

Defined in: [src/core/runnerExecution.ts:53](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runnerExecution.ts#L53)

#### Returns

[`RunContext`](/docs/api/interfaces/RunContext)

***

### execute()

> **execute**(`entry`, `setup?`, `binding?`): `Promise`\<`ExecutorResult`\>

Defined in: [src/core/runnerExecution.ts:54](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runnerExecution.ts#L54)

#### Parameters

##### entry

`RunEntry`

##### setup?

`RunSetup`

##### binding?

###### bindScope?

(`scope`, `context`) => `void`

###### metadata?

[`RunnerMetadata`](/docs/api/type-aliases/RunnerMetadata)

#### Returns

`Promise`\<`ExecutorResult`\>
