---
type: security
bump: minor
---
**A flow now stops when a sign-in is missing, and says so.** With `onAuthorizationRequired: 'tell-model'` the model reads that a person must sign in, and it may still finish with an answer. An agent that runs by itself did not hand that answer on: it ended with `CredentialConsentRequiredError`. In a flow (`Sequence`, `workflow`, `graph` and the others) the answer went to the next step as if the tool had run, and nobody heard that a sign-in was missing. If the next step was a payment, it paid. Now the flow ends with the same error before its next step, and the error has the link for the person. It is the same in the default mode when a check-in or an `ask` was approved, or a missing detail was given, and the call then needed a sign-in.

What to know when you upgrade:

- **A flow that went on now rejects.** Catch `CredentialConsentRequiredError` (`code: 'ERR_CREDENTIAL_CONSENT_REQUIRED'`) around `run()` and `resume()`, show `error.authorizationUrl` to the person, and start a new run once they have signed in. A new run starts from the first step, so a step that already paid pays again; use the default `'pause'` when that matters. A `Parallel` and a `graph` say which branch or node failed, and have this error on the `cause` of theirs, also when another branch failed too.
- **Behind a host your code cannot catch it.** `standingAgent` and `streamHandler` tell the client that the run failed, without the link. Use the default `'pause'` there.
- **A `Parallel` with `mergeOutcomesWithFn` still goes on**, because it forgives a failed branch: your function now reads `{ ok: false, error }` for it, and `error` is a text without the link. Add the branch with `{ required: true }` when the flow must not go on without it.
- **An agent's chart that you run or mount by hand** (`getSpec()` in your own `FlowChartExecutor`) ends with the error too.
- **Printing the error, or turning it into JSON, does not show the link and the session id any more**, for an agent by itself too. Code that copied the error's fields must read `error.authorizationUrl` and `error.sessionId`.
- **An agent that stopped for another question in between** forgot that a sign-in was missing, and handed its answer on after `resume()`. Now it ends with the error. A saved pause keeps neither the link nor the session id, so both are empty then, and a new run gets new ones. At a host such a question is closed when its answer ends this way, and the next message continues the conversation.
- The error of a `Parallel` or a `graph` that ends because a branch or node failed now has that failure on its `cause`.
- The run's record says which sign-in is missing (`missingSignIns`: the service, the tool, the pass and an id made for it), and never the link or the provider's session id. A `Parallel` and a `graph` keep the same for their branches (`childSignIns`), so that their error can name it after a pause too.
- **A pause that an earlier version saved** does not say that a sign-in was missing before it. Resumed with this version it goes on, as it did before.
- Not changed: a `Parallel` or a `graph` stops when a branch is itself a flow that failed, or when its provider failed, but in two cases it says only `unknown error` and has no `cause`: it is inside another flow, or a branch beside that one asked a question and the run was resumed. With FootPrintJS 14 or 15 the second case is the same for a plain agent when every branch is required. A host can keep a plain question open then, as after any other failure.
