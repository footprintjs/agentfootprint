---
title: LoopOptions
---

# Interface: LoopOptions

Defined in: [src/core-flow/Loop.ts:44](https://github.com/footprintjs/agentfootprint/blob/main/src/core-flow/Loop.ts#L44)

## Properties

### groupAssessment?

> `readonly` `optional` **groupAssessment?**: `true`

Defined in: [src/core-flow/Loop.ts:46](https://github.com/footprintjs/agentfootprint/blob/main/src/core-flow/Loop.ts#L46)

Include standing and coverage for direct Agent executions in the exit event.

***

### groupTranslator?

> `readonly` `optional` **groupTranslator?**: [`GroupTranslator`](/docs/api/interfaces/GroupTranslator)\<`unknown`\>

Defined in: [src/core-flow/Loop.ts:64](https://github.com/footprintjs/agentfootprint/blob/main/src/core-flow/Loop.ts#L64)

Optional per-COMPOSITION translator (UI-agnostic). See
`core/translator.ts`. When attached, `runner.getUIGroup()` invokes
it with the Loop's `GroupMetadata` (kind `'Loop'`, id, name, body
as the single member, plus iteration budgets in `extra`).
Returns `undefined` when omitted.

***

### id?

> `readonly` `optional` **id?**: `string`

Defined in: [src/core-flow/Loop.ts:48](https://github.com/footprintjs/agentfootprint/blob/main/src/core-flow/Loop.ts#L48)

***

### name?

> `readonly` `optional` **name?**: `string`

Defined in: [src/core-flow/Loop.ts:47](https://github.com/footprintjs/agentfootprint/blob/main/src/core-flow/Loop.ts#L47)

***

### structureRecorders?

> `readonly` `optional` **structureRecorders?**: readonly `StructureRecorder`[]

Defined in: [src/core-flow/Loop.ts:56](https://github.com/footprintjs/agentfootprint/blob/main/src/core-flow/Loop.ts#L56)

Optional build-time recorders passed through to footprintjs's
`flowChart()` factory. Each recorder observes per-node build
events (`onStageAdded` / `onSubflowMounted` / etc.) for this
composition's internal chart (Seed + IterationStart + body mount +
Guard). When omitted, no build-time observation is wired up.
