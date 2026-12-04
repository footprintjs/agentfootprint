---
title: readTurnResourceCatalog
---

# Function: readTurnResourceCatalog()

> **readTurnResourceCatalog**(`capture`, `port`, `reader`): `Promise`\<\{ `status`: `"withheld"`; \} \| \{ `rows`: [`TurnResource`](/docs/api/interfaces/TurnResource)[]; `status`: `"partial"` \| `"complete"`; \}\>

Defined in: [src/core/agent/turnResourceCatalog/read.ts:34](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/turnResourceCatalog/read.ts#L34)

Record readers obey both the retained recording policy and the host's current scoped grant.

## Parameters

### capture

[`CatalogCapture`](/docs/api/interfaces/CatalogCapture)

### port

[`TurnResourceCatalog`](/docs/api/interfaces/TurnResourceCatalog)

### reader

`MemoryIdentity`

## Returns

`Promise`\<\{ `status`: `"withheld"`; \} \| \{ `rows`: [`TurnResource`](/docs/api/interfaces/TurnResource)[]; `status`: `"partial"` \| `"complete"`; \}\>
