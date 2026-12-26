---
title: ConsentGateKind
---

# Type Alias: ConsentGateKind

> **ConsentGateKind** = `"checkIn"` \| `"ask"`

Defined in: [src/core/pause.ts:190](https://github.com/footprintjs/agentfootprint/blob/main/src/core/pause.ts#L190)

The two pause kinds whose answer is a DECISION rather than a value.

A **`'checkIn'`** pause is the tool's own consent demand, and its identity is
the evidence pack. A **`'ask'`** pause is a `toolMiddleware`'s own question.
Both are answered with `checkInApproved()` / `checkInDeclined()`, built from
the paused request so the decision names it (`ResumeDecisionError`).

Everything else is NOT a consent gate in this sense, and any value is accepted.
After `pauseHere()` / `askHuman()` the human's answer IS the tool's result. On
the 3LO credential-consent pause only a "no" is read (`approved: false`): any
other value asks the credential provider whether the person signed in.
