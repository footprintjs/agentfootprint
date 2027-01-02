---
title: SequenceInput
---

# Interface: SequenceInput

Defined in: [src/core-flow/Sequence.ts:65](https://github.com/footprintjs/agentfootprint/blob/main/src/core-flow/Sequence.ts#L65)

## Properties

### identity?

> `readonly` `optional` **identity?**: `MemoryIdentity`

Defined in: [src/core-flow/Sequence.ts:73](https://github.com/footprintjs/agentfootprint/blob/main/src/core-flow/Sequence.ts#L73)

WHO this run is for — the same tuple as `AgentInput.identity`. Every
member runs for it: its memory, its tools' `ctx.identity`. Omitted, every
member runs under this run's own conversation (`{ conversationId: runId }`),
never a namespace another run shares (`core/memberRun.ts`).

***

### message

> `readonly` **message**: `string`

Defined in: [src/core-flow/Sequence.ts:66](https://github.com/footprintjs/agentfootprint/blob/main/src/core-flow/Sequence.ts#L66)
