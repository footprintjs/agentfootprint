---
title: CodeListFilesOptions
---

# Interface: CodeListFilesOptions

Defined in: [src/provider-contract/types/code.ts:464](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/code.ts#L464)

The bounds for one nonrecursive code-session directory inventory.

## Properties

### directory?

> `readonly` `optional` **directory?**: `string`

Defined in: [src/provider-contract/types/code.ts:466](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/code.ts#L466)

Relative to the working directory. Omit or use '.' for the root.

***

### maxEntries

> `readonly` **maxEntries**: `number`

Defined in: [src/provider-contract/types/code.ts:468](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/code.ts#L468)

Inspect at most this many entries, plus one lookahead. Integer 1–128.

***

### signal?

> `readonly` `optional` **signal?**: `AbortSignal`

Defined in: [src/provider-contract/types/code.ts:469](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/code.ts#L469)
