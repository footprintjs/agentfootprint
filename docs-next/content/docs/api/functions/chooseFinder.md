---
title: chooseFinder
---

# Function: chooseFinder()

> **chooseFinder**(`input`, `catalog`): [`FinderSelection`](/docs/api/type-aliases/FinderSelection)

Defined in: [src/answer-validation/discovery/policy/select.ts:10](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/select.ts#L10)

Select one exact host-declared finder. Registration order never breaks a priority tie.

## Parameters

### input

[`FindingRequest`](/docs/api/interfaces/FindingRequest)

### catalog

readonly [`FinderSpec`](/docs/api/interfaces/FinderSpec)[]

## Returns

[`FinderSelection`](/docs/api/type-aliases/FinderSelection)
