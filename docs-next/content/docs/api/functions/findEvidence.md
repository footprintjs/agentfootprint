---
title: findEvidence
---

# Function: findEvidence()

> **findEvidence**(`input`, `host`, `signal?`): `Promise`\<[`FindingReport`](/docs/api/interfaces/FindingReport)\>

Defined in: [src/answer-validation/discovery/index.ts:31](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/index.ts#L31)

One invocation per turn. The host binds all requested facts before the first authorized read.

## Parameters

### input

[`FindingPlan`](/docs/api/interfaces/FindingPlan)

### host

[`FindingHost`](/docs/api/interfaces/FindingHost)

### signal?

`AbortSignal`

## Returns

`Promise`\<[`FindingReport`](/docs/api/interfaces/FindingReport)\>
