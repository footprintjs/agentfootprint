---
title: ToolDispatch
---

# Interface: ToolDispatch

Defined in: [src/tools/dispatch.ts:46](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/dispatch.ts#L46)

The run's own tool dispatch, delivered at execute time as `ctx.tools`
(9.76.0) — how one tool's body calls ANOTHER registered tool through the
same map the model dispatches by, instead of importing its module and
building a second query stack.

What it sees: the agent's static catalog (`.tool()` registrations plus
skill-carried tools) — the same dispatch map the tool-calls handler uses.
Tools delivered by a `ToolProvider` are NOT visible (there is no build-time
list), a stated caveat, not an accident.

What an inner call passes, in a model call's order, on ONE copy of `args`
taken when it is made: the agent's `permissionChecker` (its `sequence` holds
the earlier inner calls that ran; a `halt` ends the run once the outer call
settles) and before-tool middleware, under its derived `toolCallId`
(`<outer>#inner-<n>`); what they refuse for a model call they refuse here, by
name. It inherits the outer call's facts with `hasArtifacts: false`.
Credentials fail closed without an inner approval. A handle used after
its outer tool settles refuses. Calls during the open stage leave an
`innerToolCalls` row. After commit, refusals reach the caller without a row.

## Methods

### call()

> **call**(`name`, `args`, `opts?`): `Promise`\<`unknown`\>

Defined in: [src/tools/dispatch.ts:50](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/dispatch.ts#L50)

Run a registered tool; its result comes back exactly as returned (an absence as the absence).

#### Parameters

##### name

`string`

##### args

`unknown`

##### opts?

[`ToolDispatchCallOptions`](/docs/api/interfaces/ToolDispatchCallOptions)

#### Returns

`Promise`\<`unknown`\>

***

### has()

> **has**(`name`): `boolean`

Defined in: [src/tools/dispatch.ts:48](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/dispatch.ts#L48)

Is this name in the dispatch map? Provider-delivered tools answer false.

#### Parameters

##### name

`string`

#### Returns

`boolean`
