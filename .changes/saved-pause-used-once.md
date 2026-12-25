---
type: security
bump: minor
---
**A saved pause for a missing detail or a sign-in now runs its call once.** When the inputs layer asked for a value (`askOrAssume`), or a tool waited for a sign-in (`needs.credential`), the answer made the waiting call run. An app that resumed the same saved pause a second time (a second click, a retry, another server) made it run again, so a payment could go out twice. The second resume is now refused with `ResumeDecisionError`, `reason: 'already-answered'`, as it already was for a check-in and for a middleware's `ask`. The error's `gate` says which question it was: `'input'` or `'credential'`, beside `'checkIn'` and `'ask'`.

"Once" holds per `decisionLedger`, as for approvals. The default lives in one process's memory. If more than one server can resume the same pause, or a restart must not forget, give your agents one shared ledger.

`standingAgent` and `streamHandler` follow the same rule. When a resume fails after it used the answer, the stored pause is marked answered, a retry gets a `409`, and the next message continues the conversation. The model then reads that the waiting call may have run.

What to know when you upgrade:

- Resume a sign-in pause when the sign-in is done. A resume that comes too early uses the pause up too: either the agent asks for the sign-in again, with a new pause, or `resume()` rejects with `CredentialConsentRequiredError`. After that error, start the request again once the person has signed in. The old pause no longer works.
- A wrong answer, a stopped resume or a ledger that cannot be reached leaves the question open, and the same pause can be answered again.
- Pauses saved by an earlier release can still be answered, and are not counted.
- Not covered: a tool's own question (`askHuman`, `pauseHere`, `requestInput`). Its answer is the tool's result, and nothing refuses a second resume. Use a check-in for a call that must run once.
