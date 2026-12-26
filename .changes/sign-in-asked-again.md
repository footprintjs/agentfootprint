---
type: security
bump: minor
---
**A flow now waits until the sign-in is done.** When a tool waited for a sign-in (`needs.credential`) and the pause was resumed before the person had signed in, a flow of several agents (`Sequence`, `workflow`, `graph` and the others) went on to its next step without the call that waited. If that step was a payment, it paid without the look-up before it. It was the same when the `credentials` provider was down. Now nothing runs: no tool, no model call, no next step, and the question stays open. The rule is the same for an agent that runs by itself.

**This changes what `resume()` does with a sign-in pause:**

- **Too early:** it returns the same question again, with the provider's new link in `pauseData.authorization`. Before, the model read that the sign-in was missing and could go on with something else, and `resume()` of an agent that runs by itself rejected with `CredentialConsentRequiredError` when its model gave up. The old and the new checkpoint are of one question: the first one that is used closes both.
- **The `credentials` provider fails:** it rejects with the code `ERR_SIGN_IN_NOT_CHECKED` (in a `graph`, on the `cause`). The saved pause stays open. The provider's own error is not handed on, because it can hold a secret: the event `agentfootprint.credential.failed` has its message, on `agent.on(...)` for an agent that runs by itself and on an attached recorder for a flow too. Before, the model read that error and the run went on.
- **"No" is new:** resume with `{ approved: false }`, and a `note` if you like. The call does not run, the model reads that the person declined, and the pause is used up. A flow goes on to its next step then, as it does after a declined check-in. Before, the value was ignored.

What to know when you upgrade:

- Show the question whenever `resume()` returns one, and use its new link: the old one may have expired. `standingAgent` and `streamHandler` answer an early click with the question again and keep it, for every `durability`. Over AG-UI it is a new interrupt, so the page answers that one next; an answer to an earlier interrupt of the same sign-in is taken too, because the page may have lost a reply. The interrupt does not carry the link: your app hands it over, as it did for the first one.
- Code that caught `CredentialConsentRequiredError` around `resume()` to ask again gets the question as the result instead. `run()` with `onAuthorizationRequired: 'tell-model'` still raises that error.
- Each early click prints an error on the server's console, with the code `ERR_SIGN_IN_STILL_OPEN` and without the link. It is no failure: no `error.fatal` event is sent.
- Your own `pipeVia()` or `join` function between two steps runs again on every `resume()`, also on one that came too early.
- A chart that you resume with your own `FlowChartExecutor` cannot return the question. Its `resume()` rejects with the code `ERR_SIGN_IN_STILL_OPEN`, nothing ran, and the pause you hold is still open.
- Pauses saved by an earlier release follow the new rule. Update every server that can resume the same pause: one that still runs an earlier release goes on too early and does not know the "no", as before. Give them one shared `decisionLedger`: with a ledger each, an early click that is slow on one server can bring back a question that another server has finished, and the call can run twice.
- Not changed: a permission that refuses the call when the person comes back ends the call, and a flow goes on. When a check-in or an `ask` is approved, or a missing detail is given, and the call then needs a sign-in, a flow does not wait: the call does not run, the model reads that the sign-in is missing, and the flow goes on to its next step.
