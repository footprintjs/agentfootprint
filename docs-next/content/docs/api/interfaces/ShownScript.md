---
title: ShownScript
---

# Interface: ShownScript

Defined in: [src/lib/scriptRecord.ts:105](https://github.com/footprintjs/agentfootprint/blob/main/src/lib/scriptRecord.ts#L105)

One attached script, as `turn_end.scripts.shown` carries it.

## Properties

### bytes

> `readonly` **bytes**: `number`

Defined in: [src/lib/scriptRecord.ts:123](https://github.com/footprintjs/agentfootprint/blob/main/src/lib/scriptRecord.ts#L123)

UTF-8 bytes of the whole program.

***

### dispatch

> `readonly` **dispatch**: `number`

Defined in: [src/lib/scriptRecord.ts:111](https://github.com/footprintjs/agentfootprint/blob/main/src/lib/scriptRecord.ts#L111)

The library's identity for the call: its dispatch order within the turn.

***

### exitCode?

> `readonly` `optional` **exitCode?**: `number`

Defined in: [src/lib/scriptRecord.ts:118](https://github.com/footprintjs/agentfootprint/blob/main/src/lib/scriptRecord.ts#L118)

Only when the runner supplied one.

***

### hostReport?

> `readonly` `optional` **hostReport?**: [`HostScriptOutcome`](/docs/api/type-aliases/HostScriptOutcome)

Defined in: [src/lib/scriptRecord.ts:107](https://github.com/footprintjs/agentfootprint/blob/main/src/lib/scriptRecord.ts#L107)

Host statement, kept separate from the native label and exit code.

***

### label

> `readonly` **label**: [`ScriptLabel`](/docs/api/type-aliases/ScriptLabel)

Defined in: [src/lib/scriptRecord.ts:116](https://github.com/footprintjs/agentfootprint/blob/main/src/lib/scriptRecord.ts#L116)

***

### language?

> `readonly` `optional` **language?**: `string`

Defined in: [src/lib/scriptRecord.ts:115](https://github.com/footprintjs/agentfootprint/blob/main/src/lib/scriptRecord.ts#L115)

As declared.

***

### lines

> `readonly` **lines**: `number`

Defined in: [src/lib/scriptRecord.ts:124](https://github.com/footprintjs/agentfootprint/blob/main/src/lib/scriptRecord.ts#L124)

***

### resultWithheld?

> `readonly` `optional` **resultWithheld?**: `"over-ceiling"`

Defined in: [src/lib/scriptRecord.ts:119](https://github.com/footprintjs/agentfootprint/blob/main/src/lib/scriptRecord.ts#L119)

***

### rewritten?

> `readonly` `optional` **rewritten?**: `true`

Defined in: [src/lib/scriptRecord.ts:121](https://github.com/footprintjs/agentfootprint/blob/main/src/lib/scriptRecord.ts#L121)

A before-tool rule changed the program before dispatch.

***

### text

> `readonly` **text**: `string`

Defined in: [src/lib/scriptRecord.ts:128](https://github.com/footprintjs/agentfootprint/blob/main/src/lib/scriptRecord.ts#L128)

The program, cut at `maxBytes` — a model-written string.

***

### tool

> `readonly` **tool**: `string`

Defined in: [src/lib/scriptRecord.ts:113](https://github.com/footprintjs/agentfootprint/blob/main/src/lib/scriptRecord.ts#L113)

The name the model called.

***

### toolCallId

> `readonly` **toolCallId**: `string`

Defined in: [src/lib/scriptRecord.ts:109](https://github.com/footprintjs/agentfootprint/blob/main/src/lib/scriptRecord.ts#L109)

The provider's id for the call — display only; two calls may share one.

***

### truncated?

> `readonly` `optional` **truncated?**: `object`

Defined in: [src/lib/scriptRecord.ts:126](https://github.com/footprintjs/agentfootprint/blob/main/src/lib/scriptRecord.ts#L126)

Present when `text` is a cut: how many bytes of `bytes` it holds.

#### shownBytes

> `readonly` **shownBytes**: `number`
