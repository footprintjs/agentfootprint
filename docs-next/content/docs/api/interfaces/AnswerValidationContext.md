---
title: AnswerValidationContext
---

# Interface: AnswerValidationContext

Defined in: [src/answer-validation/types.ts:111](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L111)

Capabilities for this invocation only; retained readers close on completion.

## Properties

### artifacts

> `readonly` **artifacts**: [`AnswerEvidenceResolver`](/docs/api/interfaces/AnswerEvidenceResolver)

Defined in: [src/answer-validation/types.ts:113](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L113)

***

### signal

> `readonly` **signal**: `AbortSignal`

Defined in: [src/answer-validation/types.ts:112](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L112)

***

### toolCalls

> `readonly` **toolCalls**: [`AnswerToolCallsView`](/docs/api/interfaces/AnswerToolCallsView)

Defined in: [src/answer-validation/types.ts:115](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L115)

This run's tool calls, never another run's. Empty when no tool ran.
