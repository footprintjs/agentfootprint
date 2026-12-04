---
title: CodeFileListing
---

# Interface: CodeFileListing

Defined in: [src/provider-contract/types/code.ts:473](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/code.ts#L473)

Immediate regular file names, in provider order. Links are excluded.

## Properties

### files

> `readonly` **files**: readonly `string`[]

Defined in: [src/provider-contract/types/code.ts:475](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/code.ts#L475)

The UTF-8 JSON array of names is at most 16 KiB.

***

### truncated

> `readonly` **truncated**: `boolean`

Defined in: [src/provider-contract/types/code.ts:477](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/code.ts#L477)

Some entries may be missing because the list reached a bound or a name could not be read.
