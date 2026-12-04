---
title: ToolArtifactPutInput
---

# Type Alias: ToolArtifactPutInput

> **ToolArtifactPutInput** = `Omit`\<[`PutArtifactInput`](/docs/api/interfaces/PutArtifactInput), `"origin"`\> & `object`

Defined in: [src/artifacts/capability.ts:48](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/capability.ts#L48)

A tool's `put` — everything the caller owns EXCEPT `origin`, which the
 framework stamps from the run's own facts (never invented, never spoofed).

## Type Declaration

### bindToToolSession?

> `readonly` `optional` **bindToToolSession?**: `boolean`
