---
title: LoopInput
---

# Interface: LoopInput

Defined in: [src/core-flow/Loop.ts:67](https://github.com/footprintjs/agentfootprint/blob/main/src/core-flow/Loop.ts#L67)

## Properties

### identity?

> `readonly` `optional` **identity?**: `MemoryIdentity`

Defined in: [src/core-flow/Loop.ts:75](https://github.com/footprintjs/agentfootprint/blob/main/src/core-flow/Loop.ts#L75)

WHO this run is for — the same tuple as `AgentInput.identity`. Every
member runs for it: its memory, its tools' `ctx.identity`. Omitted, every
member runs under this run's own conversation (`{ conversationId: runId }`),
never a namespace another run shares (`core/memberRun.ts`).

***

### message

> `readonly` **message**: `string`

Defined in: [src/core-flow/Loop.ts:68](https://github.com/footprintjs/agentfootprint/blob/main/src/core-flow/Loop.ts#L68)
