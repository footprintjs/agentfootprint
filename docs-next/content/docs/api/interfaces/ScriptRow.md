---
title: ScriptRow
---

# Interface: ScriptRow

Defined in: [src/core/agent/scripts/types.ts:46](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/scripts/types.ts#L46)

One call of a declared code-running tool (`Tool.script`), on the findings
ledger — F1 (the program submitted) and F2 (what its execution record
proves), and nothing about any value.

Filed by the dispatch loop (`stages/toolCalls/evidence/scriptsOperations.ts`) while
`.namesAndNumbersFromEvidence({ code: 'match' })` or
`.scriptTravelsWithTheAnswer()` is on, through ONE writer (`rows.ts` ·
`recordScriptRow`): the call's row is KEPT CURRENT — its outcome is written
when the call settles, and a row that never settles stays `submitted`. At
the next turn boundary (seed) the row keeps its facts and loses its `text`.

## Properties

### argument

> `readonly` **argument**: `string`

Defined in: [src/core/agent/scripts/types.ts:60](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/scripts/types.ts#L60)

The declared argument that carried the program.

***

### bytes

> `readonly` **bytes**: `number`

Defined in: [src/core/agent/scripts/types.ts:64](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/scripts/types.ts#L64)

UTF-8 bytes of the program submitted to the tool.

***

### dispatch

> `readonly` **dispatch**: `number`

Defined in: [src/core/agent/scripts/types.ts:56](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/scripts/types.ts#L56)

The library's identity for the call: the 1-based order of the actual
dispatch within its turn (`rows.ts` · `recordScriptRow`). A pause and its
settlement share it; a later call that reuses the provider id is a new
dispatch. Rows are counted, read and matched by it.

***

### exitCode?

> `readonly` `optional` **exitCode?**: `number`

Defined in: [src/core/agent/scripts/types.ts:76](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/scripts/types.ts#L76)

Exactly the runner's exit code, only when it supplied one.

***

### hostReport?

> `readonly` `optional` **hostReport?**: [`HostScriptOutcome`](/docs/api/type-aliases/HostScriptOutcome)

Defined in: [src/core/agent/scripts/types.ts:74](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/scripts/types.ts#L74)

What the host runner reported for this dispatch.

***

### iteration

> `readonly` **iteration**: `number`

Defined in: [src/core/agent/scripts/types.ts:85](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/scripts/types.ts#L85)

***

### kind

> `readonly` **kind**: `"script"`

Defined in: [src/core/agent/scripts/types.ts:47](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/scripts/types.ts#L47)

***

### language?

> `readonly` `optional` **language?**: `string`

Defined in: [src/core/agent/scripts/types.ts:62](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/scripts/types.ts#L62)

The declared language, when the tool declared one.

***

### lines

> `readonly` **lines**: `number`

Defined in: [src/core/agent/scripts/types.ts:66](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/scripts/types.ts#L66)

Lines of that program (LF-separated; `0` for an empty program).

***

### outcome

> `readonly` **outcome**: [`ScriptLabel`](/docs/api/type-aliases/ScriptLabel)

Defined in: [src/core/agent/scripts/types.ts:72](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/scripts/types.ts#L72)

***

### resultWithheld?

> `readonly` `optional` **resultWithheld?**: `"over-ceiling"`

Defined in: [src/core/agent/scripts/types.ts:80](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/scripts/types.ts#L80)

The tool's own `resultCeiling` replaced the delivered result.

***

### rewritten?

> `readonly` `optional` **rewritten?**: `true`

Defined in: [src/core/agent/scripts/types.ts:82](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/scripts/types.ts#L82)

A before-tool rule changed the program before dispatch; the earlier text is on no row.

***

### serviceError?

> `readonly` `optional` **serviceError?**: `true`

Defined in: [src/core/agent/scripts/types.ts:78](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/scripts/types.ts#L78)

The runner's failure verdict was the service's, with no exit code.

***

### text?

> `readonly` `optional` **text?**: `string`

Defined in: [src/core/agent/scripts/types.ts:71](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/scripts/types.ts#L71)

The program submitted to the tool, byte for byte. ABSENT over
`MAX_SCRIPT_BYTES`, and after the row's turn ended.

***

### tool

> `readonly` **tool**: `string`

Defined in: [src/core/agent/scripts/types.ts:58](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/scripts/types.ts#L58)

The name the model called.

***

### toolCallId

> `readonly` **toolCallId**: `string`

Defined in: [src/core/agent/scripts/types.ts:49](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/scripts/types.ts#L49)

The provider's id for the call — display only; two calls may share one.

***

### turn

> `readonly` **turn**: `number`

Defined in: [src/core/agent/scripts/types.ts:84](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/scripts/types.ts#L84)

`AgentState.turnNumber` when the call was made.
