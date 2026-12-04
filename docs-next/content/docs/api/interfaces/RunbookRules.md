---
title: RunbookRules
---

# Interface: RunbookRules

Defined in: [src/core/runbook/types.ts:61](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runbook/types.ts#L61)

Rule provenance — threaded bridge → envelope → coverage sentence, so an
 answer produced under one reading of the rules can be told apart from an
 answer produced under the next.

## Properties

### name

> `readonly` **name**: `string`

Defined in: [src/core/runbook/types.ts:63](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runbook/types.ts#L63)

The rule set's name ('health-signal'). Non-empty.

***

### version

> `readonly` **version**: `string`

Defined in: [src/core/runbook/types.ts:66](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runbook/types.ts#L66)

Its version stamp ('v1'). Non-empty; bump when the READING changes,
 never for wording.
