---
type: security
bump: minor
---
**A saved pause for a missing detail or a sign-in now runs its call once.** When the inputs layer asked for a value (`askOrAssume`), or a tool waited for a sign-in (`needs.credential`), the answer made the waiting call run. An app that resumed the same saved pause a second time (a second click, a retry, another server) made it run again, so a payment could go out twice. The second resume is now refused with `ResumeDecisionError`, `reason: 'already-answered'`, as it already was for a check-in and for a middleware's `ask`. The error's `gate` says which question it was: `'input'` or `'credential'`, beside `'checkIn'` and `'ask'`.

"Once" holds per `decisionLedger`. The default lives in one process's memory: without a shared ledger, each further server, and each restart, can run the call once more. If more than one server can resume the same pause, or a restart must not forget, give your agents one shared ledger. An approval asked under a ledger with a `storeId` refuses an agent that has another ledger; these two pauses do not.

`standingAgent` and `streamHandler` follow the same rule. When a resume fails after it used the answer, the stored pause is marked answered, the same answer again is refused, and the next message goes through. An agent continues the conversation then, and its model reads that the waiting call may have run. A flow of several agents keeps no conversation: the next message starts it from the beginning, and its model is told nothing. The official AG-UI client keeps the interrupt in that case: the AG-UI guide shows how a page lets it go, at each of the two hosts.

What to know when you upgrade:

- **Resume a sign-in pause when the sign-in is done.** Too early, its call does not run. When the model asks for the sign-in again, resume the new pause. Otherwise an agent that runs by itself can be resumed again from the same pause, unless it went on to another tool call. A flow of several agents (`Sequence`, `workflow`, `graph`, a chart of your own) goes on to its next step without that call, so its pause is used up. The same holds when the `credentials` provider fails or a permission refuses the call. Before this release, each further resume ran the next step again.
- **Check what already ran before the person starts the request again.** A new request runs the whole flow again, also the steps that went on without the sign-in.
- `standingAgent` with `durability: 'sync'` or `'async'` drops the saved pause when a sign-in was answered too early, as before. When the model asks for the sign-in again, the new question is kept. Otherwise the person starts the request again.
- An answer that does not name the question, or a resume stopped before its answer was used, leaves the question open. When a value does not fit, the library asks a new question, and the first one is refused from then on. If the ledger cannot be reached, nothing runs. A host then keeps the question open only when the ledger's `isSpent` can say that the answer was not recorded.
- Update every server that can resume the same pause: one that still runs an earlier release does not count these pauses. Pauses saved by an earlier release can still be answered, and are not counted. A pause whose record was damaged in the store is refused, `'request-not-recorded'`.
- TypeScript: `ResumeDecisionError.gate` has two more values, so code that stores it as `ConsentGateKind` no longer compiles.
- Not covered: a tool's own question (`askHuman`, `pauseHere`, `requestInput`), whose answer is the tool's result, and a question asked inside a chart used as a tool. Nothing refuses a second resume of those. Use a check-in on the agent's own tool for a call that must run once.
