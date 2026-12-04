---
title: ToolDispatchCallOptions
---

# Interface: ToolDispatchCallOptions

Defined in: [src/tools/dispatch.ts:2](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/dispatch.ts#L2)

Options for one [ToolDispatch.call](/docs/api/interfaces/ToolDispatch#call).

## Properties

### allowAbsent?

> `readonly` `optional` **allowAbsent?**: `boolean`

Defined in: [src/tools/dispatch.ts:22](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/dispatch.ts#L22)

Declare an inner ABSENCE survivable (9.76.0). By default a dispatch
consumer that composes answers (runbookAsTool) propagates an inner
`absent()` as its own answer — "the inventory found nothing" IS the
runbook's result, and pretending to a verdict over it would be the
confident-partial-answer failure. Pass `true` when the caller can carry
on without this source and will state the gap itself (usually as a
coverage entry). The raw dispatch delivered on `ctx.tools` returns every
result untouched either way — the propagation policy belongs to the
consumer that wraps it.

***

### resolveWants?

> `readonly` `optional` **resolveWants?**: `true`

Defined in: [src/tools/dispatch.ts:8](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/dispatch.ts#L8)

Resolve declared artifact references for this call under an explicit host
enrollment through agentfootprint/hosting. Ineligible calls refuse before
issuing an artifact read.

***

### signal?

> `readonly` `optional` **signal?**: `AbortSignal`

Defined in: [src/tools/dispatch.ts:10](https://github.com/footprintjs/agentfootprint/blob/main/src/tools/dispatch.ts#L10)

Abort signal for the inner call. Defaults to the outer call's own.
