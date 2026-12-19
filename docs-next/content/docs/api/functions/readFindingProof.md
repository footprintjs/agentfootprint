---
title: readFindingProof
---

# Function: readFindingProof()

> **readFindingProof**(`host`, `step?`, `signal?`): `Promise`\<[`FindingProofResult`](/docs/api/type-aliases/FindingProofResult)\>

Defined in: [src/answer-validation/discovery/replay/read.ts:60](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/replay/read.ts#L60)

Reopen one host-pinned result, starting at its answer. Pass a returned parent ID to step back.
Access is checked before storage and again before disclosure. Reads never run a business tool.

## Parameters

### host

[`FindingProofHost`](/docs/api/interfaces/FindingProofHost)

### step?

`string` = `'answer'`

### signal?

`AbortSignal`

## Returns

`Promise`\<[`FindingProofResult`](/docs/api/type-aliases/FindingProofResult)\>
