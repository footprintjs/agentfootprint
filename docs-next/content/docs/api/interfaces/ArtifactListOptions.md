---
title: ArtifactListOptions
---

# Interface: ArtifactListOptions

Defined in: [src/artifacts/types.ts:180](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/types.ts#L180)

Options for `list` — the cursor convention `MemoryStore.list` set.

## Properties

### cursor?

> `readonly` `optional` **cursor?**: `string`

Defined in: [src/artifacts/types.ts:182](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/types.ts#L182)

Continuation token from a previous page. Omit for the first page.

***

### limit?

> `readonly` `optional` **limit?**: `number`

Defined in: [src/artifacts/types.ts:184](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/types.ts#L184)

Maximum rows this page. Adapters may cap it lower.
