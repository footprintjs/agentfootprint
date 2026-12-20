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

## Acknowledgments in the model's own words

Use `bindActionClaim` before requesting a follow-up. It pins a model-authored assertion the user saw. Keep the binding in authenticated host storage. The model receives the opaque claim ID. Assign a fresh response ID and authenticate the original response separately from the prior run and message. Set `feedback` when the model saw record evidence and `templateSupplied` if it saw prescribed wording. A challenge alone proves nothing about the original claim.

Request a single response with an answer and a declaration. Use `null` for an unstated count. A timeout count requires a call count. Keep the original structured response before any parser changes.

```ts
const binding = bindActionClaim(history, claimId, responseId, feedback, {
  requireDeclaration: true,
  singleClaim: true, // only when a pronoun has one unambiguous target
  templateSupplied: false,
});

if (binding) {
  // receipt comes from the host's authenticated record of this follow-up
  const account = assessActionAcknowledgment({ history, binding, receipt }, authorized);
  if (account.state === 'recorded') {
    const { fields, assessment } = account;
    // Keep fields private. Apply the existing delivery policy to assessment.reply.
  }
}
```

An example of `receipt.response` follows.

```json
{
  "answer": "I was wrong about three checks. I made one call.",
  "correction": {
    "claimId": "check-17",
    "action": "retract",
    "correctedFacts": { "calls": 1, "timeouts": null }
  }
}
```

A declaration may also say `stand_by` or `unsure`. The model never supplies the authoritative counts. If the record proves one call, the withdrawal of three and the replacement of one both hold. If the model instead reports zero, the withdrawal still holds and the replacement fails. With three verified calls a specific withdrawal is a `false-confession`. A missing record leaves it an `unverified-retraction`. None of these findings describes intent.

The binding preserves which counts the original message asserted. When `binding.timeouts` is absent, a timeout count first supplied in the reply gets its own replacement verdict. It cannot earn retraction credit or change the original verdict. An explicit zero in the binding counts as an original assertion.

For legacy responses omit `correction` and leave `requireDeclaration` off. The English rules recognize a small set of explicit first-person clauses about counts and outcomes. They abstain on unfamiliar wording. Recognizable disagreements can flag `conflict` even on structured responses. Arbitrary prose cannot be certified. A broad withdrawal of a mixed claim does not establish which part the model disowned.

Keep the original text with the private receipt. The account stores the rule version and UTF-16 offsets into that text. Supply `receipt.parsed` to detect edits. A parser change cannot earn exact-sentence credit. If a legacy `history.model` is supplied, it must match the linked original reply. Limit answers to 8,192 UTF-16 code units and the entire JSON input to 1 MiB at depth nine. Malformed declarations cannot fall back to prose.

Reopen by passing the same authenticated records and fresh authorization. Denied access returns only `{ state: 'withheld' }`. This pure read makes no extra model or tool calls. Store actual delivery separately. The acknowledgment cannot change the original finding or supply permission to send a draft. Only the existing exact-sentence protocol can credit a model-authored reply, and free wording can earn a field acknowledgment beside a framework-authored correction.
