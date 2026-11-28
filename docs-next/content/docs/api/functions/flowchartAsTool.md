---
title: flowchartAsTool
---

# Function: flowchartAsTool()

> **flowchartAsTool**(`opts`): [`Tool`](/docs/api/interfaces/Tool)

Defined in: [src/core/flowchartAsTool.ts:392](https://github.com/footprintjs/agentfootprint/blob/main/src/core/flowchartAsTool.ts#L392)

Wrap a footprintjs `FlowChart` as a `Tool` the Agent's LLM can call.

On execute:
  1. Constructs a fresh `FlowChartExecutor(flowchart)` per call (so
     consecutive invocations don't share state).
  2. Attaches each `opts.recorders` entry via
     `executor.attachCombinedRecorder` — the SAME recorder instances
     attach to every invocation's fresh executor (see the option's
     JSDoc for the shared-state / runId implications).
  3. Calls `executor.run({ input: args, env: { signal } })` with the
     LLM-supplied args + the agent's abort signal.
  4. By default a paused run throws an Error with the checkpoint attached
     (`error.checkpoint`). The agent loop does NOT surface it: inside an
     Agent the throw becomes a tool error for the model (step 6), and the
     checkpoint reaches only a direct caller of `execute`.
  5. If the run completed, calls `resultMapper(snapshot)` (or the
     default JSON.stringify) and returns the string. The snapshot is
     the SERVED view (`servableSnapshot`): redacted when `redact` is
     set, raw otherwise — the same view the kept record holds.
  6. If the run threw, the error propagates — the Agent's
     tool-call handler converts it to a synthetic error string for
     the LLM to see + recover from.
  7. With `keepRecord: true`, files the inner record under
     `ctx.toolCallId` on ALL THREE exits (ok / error / paused) —
     "why did it fail?" is the question most likely to come next.

## Parameters

### opts

[`FlowchartAsToolOptions`](/docs/api/interfaces/FlowchartAsToolOptions)

## Returns

[`Tool`](/docs/api/interfaces/Tool)
