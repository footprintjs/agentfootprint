---
type: security
bump: minor
---
**A crash does not lose a missing sign-in any more.** With `onAuthorizationRequired: 'tell-model'` a run that still misses a sign-in ends with `CredentialConsentRequiredError`, not with the model's answer. When such a run stopped for another reason first, for example because the model was down, its checkpoint did not say that a sign-in was missing. `resumeOnError` then handed on whatever the model answered, as if the tool had run. Now the checkpoint says it, and the retried run ends with the same error until a call gets the sign-in.

  What to know when you upgrade:

  - **`resumeOnError` can now reject with `CredentialConsentRequiredError`** (`code: 'ERR_CREDENTIAL_CONSENT_REQUIRED'`) where it returned an answer. If the model called the tool again in the retry, the error has a new link. If not, `error.authorizationUrl` is empty, and a new run gets a new link.
  - **`AgentRunCheckpoint` has a new optional field, `missingSignIns`:** the service, the tool, the pass and an id, never the link or the provider's session id. It is there only when a sign-in is missing; every other checkpoint is as before. A damaged list is refused with a `TypeError`.
  - **Save `error.checkpoint` from the `RunCheckpointError`.** `agent.checkpoint()` is made for the person's next message, which starts a new turn, so it does not have the field.
  - A checkpoint that an earlier version saved does not say what was missing. Retried with this version it goes on, as it did before. An earlier version ignores the new field.
  - Not changed: the default `'pause'`, `followUp()` and `run({ continueFrom })`.
