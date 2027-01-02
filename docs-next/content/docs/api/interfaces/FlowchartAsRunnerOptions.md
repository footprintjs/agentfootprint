---
title: FlowchartAsRunnerOptions<State>
---

# Interface: FlowchartAsRunnerOptions\<State\>

Defined in: [src/core/flowchartAsRunner/types.ts:4](https://github.com/footprintjs/agentfootprint/blob/main/src/core/flowchartAsRunner/types.ts#L4)

A version identifies the rule even when its steps and connections have not changed.

## Type Parameters

### State

`State` *extends* `object`

## Properties

### answer

> `readonly` **answer**: (`state`) => `string`

Defined in: [src/core/flowchartAsRunner/types.ts:11](https://github.com/footprintjs/agentfootprint/blob/main/src/core/flowchartAsRunner/types.ts#L11)

Select the text to pass on, once the chart has completed.

#### Parameters

##### state

`Readonly`\<`State`\>

#### Returns

`string`

***

### flowchart

> `readonly` **flowchart**: `FlowChart`\<`unknown`, `TypedScope`\<`State`\>\>

Defined in: [src/core/flowchartAsRunner/types.ts:9](https://github.com/footprintjs/agentfootprint/blob/main/src/core/flowchartAsRunner/types.ts#L9)

A built chart. Its input is { message }.

***

### id

> `readonly` **id**: `string`

Defined in: [src/core/flowchartAsRunner/types.ts:5](https://github.com/footprintjs/agentfootprint/blob/main/src/core/flowchartAsRunner/types.ts#L5)

***

### name

> `readonly` **name**: `string`

Defined in: [src/core/flowchartAsRunner/types.ts:6](https://github.com/footprintjs/agentfootprint/blob/main/src/core/flowchartAsRunner/types.ts#L6)

***

### version

> `readonly` **version**: `string`

Defined in: [src/core/flowchartAsRunner/types.ts:7](https://github.com/footprintjs/agentfootprint/blob/main/src/core/flowchartAsRunner/types.ts#L7)
