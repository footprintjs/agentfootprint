---
type: security
bump: minor
---
**A saved pause for a missing detail or a sign-in now runs its call once.** When the inputs layer asked for a value (`askOrAssume`), or a tool waited for a sign-in (`needs.credential`), the answer made the waiting call run. An app that resumed the same saved pause a second time (a second click, a retry, another server) made it run again, so a payment could go out twice. The second resume is now refused with `ResumeDecisionError`, `reason: 'already-answered'`, as it already was for a check-in and for a middleware's `ask`. The error's `gate` says which question it was: `'input'` or `'credential'`, beside `'checkIn'` and `'ask'`.

"Once" holds per `decisionLedger`. The default lives in one process's memory. If more than one server can resume the same pause, or a restart must not forget, give your agents one shared ledger. An approval asked under the default ledger, or under one with a `storeId`, refuses an agent that has another ledger; these two pauses do not.

`standingAgent` and `streamHandler` follow the same rule. When a resume fails after it used the answer, the stored pause is marked answered, the same answer again is refused, and the next message continues the conversation. The model then reads that the waiting call may have run. The official AG-UI client keeps the interrupt in that case: the AG-UI guide shows how a page lets it go, at each of the two hosts.

What to know when you upgrade:

- **Resume a sign-in pause when the sign-in is done.** Too early, its call does not run. An agent that runs by itself can be resumed again from the same pause, unless it went on to another tool call. In a flow of several agents (`Sequence`, `workflow`, `graph`, a chart of your own) the flow goes on to its next step without that call, so the pause is used up: the person starts the request again. Before this release, each further resume ran the next step again.
- `standingAgent` with `durability: 'sync'` or `'async'` keeps no pause after a sign-in that was answered too early, as before: the person starts the request again.
- An answer that is not accepted, or a resume stopped before its answer was used, leaves the question open. If the ledger cannot be reached, nothing runs. A host then keeps the question open only when the ledger's `isSpent` can say that the answer was not recorded.
- Pauses saved by an earlier release can still be answered, and are not counted. A pause whose record was damaged in the store is refused, `'request-not-recorded'`.
- TypeScript: `ResumeDecisionError.gate` has two more values, so code that stores it as `ConsentGateKind` no longer compiles.
- Not covered: a tool's own question (`askHuman`, `pauseHere`, `requestInput`), whose answer is the tool's result, and a question asked inside a chart used as a tool. Nothing refuses a second resume of those. Use a check-in on the agent's own tool for a call that must run once.
