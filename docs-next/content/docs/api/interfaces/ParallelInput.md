---
title: ParallelInput
---

# Interface: ParallelInput

Defined in: [src/core-flow/Parallel/types.ts:45](https://github.com/footprintjs/agentfootprint/blob/main/src/core-flow/Parallel/types.ts#L45)

## Properties

### identity?

> `readonly` `optional` **identity?**: `MemoryIdentity`

Defined in: [src/core-flow/Parallel/types.ts:53](https://github.com/footprintjs/agentfootprint/blob/main/src/core-flow/Parallel/types.ts#L53)

WHO this run is for — the same tuple as `AgentInput.identity`. Every
member runs for it: its memory, its tools' `ctx.identity`. Omitted, every
member runs under this run's own conversation (`{ conversationId: runId }`),
never a namespace another run shares (`core/memberRun.ts`).

***

### message

> `readonly` **message**: `string`

Defined in: [src/core-flow/Parallel/types.ts:46](https://github.com/footprintjs/agentfootprint/blob/main/src/core-flow/Parallel/types.ts#L46)
