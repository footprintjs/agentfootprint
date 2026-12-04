---
title: reportScriptOutcome
---

# Function: reportScriptOutcome()

> **reportScriptOutcome**(`ctx`, `outcome`): `boolean`

Defined in: [src/core/agent/scripts/hostReport.ts:32](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/scripts/hostReport.ts#L32)

Report what the host's runner said during this script call. The first valid
report is attached separately from the framework's execution evidence.
Returns false outside an active recorded script call, or for a second or
invalid report. A service error leaves the program's outcome unknown.

## Parameters

### ctx

[`ToolExecutionContext`](/docs/api/interfaces/ToolExecutionContext)

### outcome

[`HostScriptOutcome`](/docs/api/type-aliases/HostScriptOutcome)

## Returns

`boolean`
