---
title: ToolCallEntry
---

# Interface: ToolCallEntry

Defined in: [src/provider-contract/innerCalls.ts:60](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/innerCalls.ts#L60)

One entry in the in-flight tool-call sequence delivered to
`PermissionChecker.check()` since v2.12. Lets sequence-aware
policies (exfil chain detection, idempotency limits, cost guards)
inspect what has already been dispatched: the model's calls, and each
call a tool made through `ctx.tools.call` right after its outer call.

Derived from `scope.history` at check time — single source of truth,
survives `agent.resumeOnError(checkpoint)` correctly.

## Properties

### args

> `readonly` **args**: `Readonly`\<`Record`\<`string`, `unknown`\>\> \| `undefined`

Defined in: [src/provider-contract/innerCalls.ts:64](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/innerCalls.ts#L64)

Bound tool arguments in permission questions. Public halt reports use the inner tool's shown view.

***

### inner?

> `readonly` `optional` **inner?**: `true`

Defined in: [src/provider-contract/innerCalls.ts:70](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/innerCalls.ts#L70)

`true` on a call a tool made through `ctx.tools.call` (`provider-contract/innerCalls.ts`); absent on the model's own.

***

### iteration

> `readonly` **iteration**: `number`

Defined in: [src/provider-contract/innerCalls.ts:66](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/innerCalls.ts#L66)

ReAct iteration the call was dispatched on.

***

### name

> `readonly` **name**: `string`

Defined in: [src/provider-contract/innerCalls.ts:62](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/innerCalls.ts#L62)

Tool name dispatched.

***

### providerId?

> `readonly` `optional` **providerId?**: `string`

Defined in: [src/provider-contract/innerCalls.ts:68](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/innerCalls.ts#L68)

`'local'` (`.tool(...)` / `staticTools(...)`) or the resolving `ToolProvider.id` — lets exfil rules match on origin.
