---
title: resumeToolResult
---

# Function: resumeToolResult()

> **resumeToolResult**(`result`): `PageResult`

Defined in: [src/core/resumeToolResult.ts:22](https://github.com/footprintjs/agentfootprint/blob/main/src/core/resumeToolResult.ts#L22)

Supply a trusted page tool's status and content to Agent.resume after
pauseHere. Construct this in the resuming process, after validating the
page reply, using the same library instance as the agent. A serialized
copy is ordinary data. No effects are accepted.

## Parameters

### result

`PageResult` & `object`

The tool’s content and declared status. An empty effects array is optional.

## Returns

`PageResult`

## Example

```ts
agent.resume(checkpoint, resumeToolResult({ status: 'failure', content: 'View expired.' }))
```
