---
title: explainFindingTool
---

# Function: explainFindingTool()

> **explainFindingTool**(`host`): [`Tool`](/docs/api/interfaces/Tool)\<\{ `step`: `string`; \}, [`FindingProofResult`](/docs/api/type-aliases/FindingProofResult)\>

Defined in: [src/trace-toolpack/explainFinding.ts:13](https://github.com/footprintjs/agentfootprint/blob/main/src/trace-toolpack/explainFinding.ts#L13)

Give an agent a read-only view of one saved finding. Bind the pin and the current
caller's authorization in the host. The model can select only a step in this result.

## Parameters

### host

[`FindingProofHost`](/docs/api/interfaces/FindingProofHost)

## Returns

[`Tool`](/docs/api/interfaces/Tool)\<\{ `step`: `string`; \}, [`FindingProofResult`](/docs/api/type-aliases/FindingProofResult)\>
