---
type: security
---
**Permissions, approvals and private values: six repairs.** Please update, above all when your agents make payments or change data, when they ask a person for approval or a sign-in, or when you use `redact`.

- **An old "yes" from an AG-UI page cannot approve a new question.** The page chooses the run id. A page that sent the same id with every request gave the first question of every run the same id, so an approval that was sent twice could approve the next payment. The same was true for the result of a tool that runs in the page. These ids now carry a random part from the server, and an answer to an earlier question is refused.
- **A permission that was taken back stops the call.** The `permissionChecker` was asked first, and then the call could wait: for a credential, for a person, for a before-tool rule that answers with a promise. A permission taken back meanwhile did not count. Now the checker is asked again right before the tool starts, if the call waited. A short moment always remains between that answer and the tool's first line.
- **An approval is used up when its call is refused by the findings check.** When `.findings()` was switched on while a flow waited, and the stored call did not pass, the same saved pause could be resumed again and again. The step after it, which can be a payment, ran every time.
- **A hidden reason stays hidden in the report of a `Parallel` or a `graph`.** When `redact` named the reason of a refusal (a denied message, a stop by a permission rule), the record kept it out of the member, and still showed it in the error of the `Parallel` or `graph` around that member.
- **The link of a sign-in does not reach a recorder.** A recorder added with `attach()` got the link in the engine's `onPause` event. Whoever has that link can finish the sign-in. The pause that `run()` and `resume()` return has it, as before.
- **A result rule is looked up once.** The library looked up `onToolResult` twice for each result. When the rule object changed in between, for example in a reload, the model could read a result that the rule refuses.

What to know when you upgrade:

- **Your `permissionChecker` can be asked twice about one call.** The second question is about the arguments that will run. When a before-tool rule rewrote them, the checker now sees the rewritten arguments too, and can refuse a call that went through before. Each question sends its own `permission.check` event. A checker that counts its questions counts too many: count the calls in `sequence`.
- **Ids of AG-UI questions and tool calls look different.** They are longer. Do not take them apart.
- **Read the sign-in link from the returned pause**, `pauseData.authorization`, if you took it from `onPause`. An agent's chart that you run with your own `FlowChartExecutor` keeps the link in its question.
- **A `Parallel` or a `graph` inside another one**, with a reason that `redact` hides: the error that the outer one throws says that the text is hidden, and has no `cause`. A `Sequence` inside a `Parallel` already did this. One that runs by itself still throws the whole error.
- The record of a `Parallel` or a `graph` has a new entry, `childRefusals`: which member was refused, and the kind of refusal.
