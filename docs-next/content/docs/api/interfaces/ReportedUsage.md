---
title: ReportedUsage
---

# Interface: ReportedUsage

Defined in: [src/provider-contract/types/provider.ts:96](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/provider.ts#L96)

Usage counters reported by the effective adapter for one provider attempt.

## Properties

### cacheRead?

> `readonly` `optional` **cacheRead?**: `number`

Defined in: [src/provider-contract/types/provider.ts:103](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/provider.ts#L103)

***

### cacheWrite?

> `readonly` `optional` **cacheWrite?**: `number`

Defined in: [src/provider-contract/types/provider.ts:104](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/provider.ts#L104)

***

### final

> `readonly` **final**: `boolean`

Defined in: [src/provider-contract/types/provider.ts:108](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/provider.ts#L108)

False when the transport did not establish a final usage report.

***

### input?

> `readonly` `optional` **input?**: `number`

Defined in: [src/provider-contract/types/provider.ts:101](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/provider.ts#L101)

***

### inputBasis

> `readonly` **inputBasis**: `"fresh"` \| `"total"`

Defined in: [src/provider-contract/types/provider.ts:100](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/provider.ts#L100)

Whether input excludes cache traffic or already includes it.

***

### model?

> `readonly` `optional` **model?**: `string`

Defined in: [src/provider-contract/types/provider.ts:98](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/provider.ts#L98)

Effective adapter route, when different from the requested shorthand.

***

### output?

> `readonly` `optional` **output?**: `number`

Defined in: [src/provider-contract/types/provider.ts:102](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/provider.ts#L102)

***

### thinking?

> `readonly` `optional` **thinking?**: `number`

Defined in: [src/provider-contract/types/provider.ts:106](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/provider.ts#L106)

Reported reasoning detail. A reader must never add it to output.
