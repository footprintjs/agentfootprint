---
title: flowchartAsRunner
---

# Function: flowchartAsRunner()

> **flowchartAsRunner**\<`State`\>(`options`): `FlowchartRunner`\<`State`\>

Defined in: [src/core/flowchartAsRunner.ts:15](https://github.com/footprintjs/agentfootprint/blob/main/src/core/flowchartAsRunner.ts#L15)

Run a typed footprintjs chart on its own or as a step of another runner.
Write your fields on the scope and finish with a step that returns nothing.
As with any native mount, an explicit terminal return replaces that state.
End a fork with a plain step to select from the final state.

The selector runs before a parent can see the result. A pause defers it
until resume. A missing or blank answer fails the run.

## Type Parameters

### State

`State` *extends* `object`

## Parameters

### options

[`FlowchartAsRunnerOptions`](/docs/api/interfaces/FlowchartAsRunnerOptions)\<`State`\>

## Returns

`FlowchartRunner`\<`State`\>
