---
title: canResume
---

# Function: canResume()

> **canResume**(`error`): `boolean`

Defined in: [src/core/runCheckpoint.ts:273](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runCheckpoint.ts#L273)

Can `agent.resumeOnError(checkpoint)` plausibly succeed for this failure?

`true` for the transient classes resume exists for; `false` for the ones
where replaying the same request reproduces the same refusal (a request too
large for the context window, rejected credentials, a malformed request).
The cause alone cannot reveal an expired current-turn data reader. Check
the checkpoint first, even when the provider reported a transient fault.

## Parameters

### error

`unknown`

## Returns

`boolean`

## Example

```ts
import { canResume, RunCheckpointError } from 'agentfootprint';

try {
  await agent.run({ message });
} catch (err) {
  if (err instanceof RunCheckpointError && !err.checkpoint.currentTurnDataRequired && canResume(err.cause)) {
    await agent.resumeOnError(err.checkpoint);
  } else {
    throw err; // fix the request; the checkpoint is evidence, not a retry handle
  }
}
```
