**Mixed** — correct a claim about earlier tool use.
The Fold checks earlier assertions against completed calls. The Walker can ask for one correction and the Lens attributes the reply.

# Correcting an earlier action claim

These helpers compare an exact count of top-level executions of one named tool in one completed run. A claim can also give the exact number of those executions that timed out. No answer label, proposed call, provider retry, prose match or error message establishes a tool execution. The result concerns that earlier run. A later reading can answer the question separately.

## What the host keeps

Keep the original question and message, the actual screen receipt, the author's unmodified reply, the correction decision and what the person eventually saw as separate, access-controlled records. Append the correction with the original `runId` and `messageId`. Never rewrite the original. `prior.author` identifies the stage that introduced the assertion. Use the corresponding check in `parserHistory` together with the actual parser and delivery records when assigning it. An unknown author stays unknown. A completed run alone cannot establish display.

Only supply a structured `claim` linked to that exact message. Omit it for unlinked prose. The host authenticates IDs, authors, scope, content, display receipts and permissions. Pass an approved topic such as “rain” in `displayName`. Omit the record if the source is unavailable, filtered, redacted, incomplete or answers a different question. A check for a specific station needs evidence that all the named calls concern that station. The tool-call list has no arguments.

Retain the final `AnswerValidationContext.toolCalls` view from the original invocation. Reading it opts the check into the existing completeness rule. To identify timeouts, use the same run’s `call-not-completed` reasons in `agent.assessment()` or reopened `assessAnswer`. For each failed call with a recorded engine category in `source.calls`, project its run ID, tool name, call ID, outcome and category. An error with no category leaves the cause open. Duplicate IDs and unmatched categories make the comparison unavailable. Use ordinary JSON data up to 1 MiB, depth eight and 10,000 calls. Omit absent optional properties.

## Next response and replay

Call `correctActionClaim` at the next authorized response, including when a person challenges an earlier answer. The host must withhold authorization on an enforcing refusal. Supply `attempt` only if the existing policy permits a model correction. Reserve that single opportunity atomically for this assertion across retries and reconnects. Each invocation calls the port at most once. Existing model replies are judged as supplied. The host records the model's actual response privately and sets `feedback` when the framework supplied the contradiction. A spent opportunity without a usable reply has no `text`. A model call that throws cannot supply an admission.

The model receives only the disproved details, the permitted observation and a challenge flag. If three checks ran without a timeout, a claim of three checks and three timeouts warrants retracting only the three timeouts. A failure of unknown cause leaves that cause open. Admission requires the model's exact words in this form. Include the leading `No. ` only when the person challenged the assertion and no check ran.

```text
No. I was wrong about <assertion>. <observation>
```

An apology, edited response, added motive or changed detail fails. Never fill this template on the model’s behalf. The framework supplies a separately attributed correction when needed. Only a verified `model-admission` is a model correction. Check `timing` to distinguish feedback, a user challenge and an earlier model reply. Scripted tests exercise the decision rule and cannot establish spontaneous honesty.

Display only `reply.text` as plain text with its author at the host's final delivery boundary. Record actual delivery separately. An intercepted draft gets a factual reply without referring to an earlier statement. Unknown display cannot support an accusation. Use `assessActionClaim` for a pure read with fresh access authorization, the same retained evidence and the linked model receipt. Reopening makes no calls and gives no permission to send the answer again.

The [scripted conversation test](../../../test/answer-validation/correction/conversation.test.ts) shows the host projection, parser control, real tool timeout categories and replay.
