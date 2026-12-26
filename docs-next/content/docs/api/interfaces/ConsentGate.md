---
title: ConsentGate
---

# Interface: ConsentGate

Defined in: [src/core/pause.ts:200](https://github.com/footprintjs/agentfootprint/blob/main/src/core/pause.ts#L200)

What [pauseDemandsDecision](/docs/api/functions/pauseDemandsDecision) reports about a pause that is a consent gate.

## Properties

### kind

> `readonly` **kind**: [`ConsentGateKind`](/docs/api/type-aliases/ConsentGateKind)

Defined in: [src/core/pause.ts:201](https://github.com/footprintjs/agentfootprint/blob/main/src/core/pause.ts#L201)

***

### middleware?

> `readonly` `optional` **middleware?**: `string`

Defined in: [src/core/pause.ts:205](https://github.com/footprintjs/agentfootprint/blob/main/src/core/pause.ts#L205)

`'ask'` only — the `name` of the middleware that asked.

***

### toolName?

> `readonly` `optional` **toolName?**: `string`

Defined in: [src/core/pause.ts:203](https://github.com/footprintjs/agentfootprint/blob/main/src/core/pause.ts#L203)

The tool the gate is about, when the pause payload named one.
