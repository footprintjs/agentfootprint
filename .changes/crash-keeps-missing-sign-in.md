---
type: security
bump: minor
---
**A crash does not make the retry forget a missing sign-in any more.** With `onAuthorizationRequired: 'tell-model'` a run that still misses a sign-in ends with `CredentialConsentRequiredError`, not with the model's answer. When such a run stopped for another reason first, for example because the model was down, its checkpoint did not say that a sign-in was missing. `resumeOnError` then returned whatever the model answered, at most with the general note "Not sure — a call was refused". Now the checkpoint says it, and the retried run ends with the same error until a call gets the sign-in.

  What to know when you upgrade:

  - **`resumeOnError` can now reject with `CredentialConsentRequiredError`** (`code: 'ERR_CREDENTIAL_CONSENT_REQUIRED'`) where it returned an answer. If the model asked for that sign-in again in the retry, the error has a new link. If not, `error.authorizationUrl` is empty, and `error.service` says what is missing.
  - **Do not repeat `resumeOnError` in a loop on this error.** The model has read that it cannot sign in, so it may only answer each time, and each try is a model call. Once the person has signed in, go on with `run({ message: 'I have signed in, please go on', continueFrom: checkpoint })`, where `checkpoint` is the one you gave to `resumeOnError`, or start a new run. Both are a new turn, which does not know what was missing: if the model answers without calling the tool, you get that answer.
  - **`AgentRunCheckpoint` has a new optional field, `missingSignIns`:** the service, the tool, the pass and an id, never the link or the provider's session id. It is there only when a sign-in is missing; every other checkpoint is as before. A store with a fixed list of fields must add it, or the retry returns the answer as before. A damaged list is refused with a `TypeError`.
  - **Save `error.checkpoint` from the `RunCheckpointError` for a retry.** `agent.checkpoint()` is made for the person's next message, which starts a new turn, so it does not have the field.
  - This is for an agent that runs by itself: a flow has no `resumeOnError`, and a host starts a new turn with the next message, as before.
  - The saved conversation ends before the pass that crashed. So a sign-in that arrived only in that pass still counts as missing until the retry calls the tool again. That tool may have run before the crash, and it then runs again, like every tool of a pass that was cut off.
  - The text of the error says "That call did not run" instead of "The tool did not run", because the same tool may have run in another call.
  - A checkpoint that an earlier version saved does not say what was missing. Retried with this version it goes on, as it did before. An earlier version ignores the new field.
  - Not changed: the default `'pause'`, and what `followUp()` and `run({ continueFrom })` do with a good checkpoint.
