**Walker** — the existing native pause resume doors.

# Tool-call resume

The parent handler retains consent admission, durability, clock and findings ordering, then selects exactly one existing door. Each door keeps its original result/history/judge/script/event/settlement and carrier-clearing order. Ephemeral frames are ordinary invocation arguments and never enter AgentState or a checkpoint. An unanswered plain pause still refuses before clearing its carrier.

These functions use the existing tool resolver, invocation and native pause handler. They introduce no dispatcher, scheduler, run registry or additional execution engine. No broad shared finisher replaces the different door contracts.

The check-in, middleware-ask and credential doors use `access/resumedAdmission.ts` before requesting credentials or entering the tool. The policy reads detached copies of the approved arguments: a reference stays a reference, although the tool gets the stored data behind it (`../access/askedArguments.ts`). Each recheck is recorded in order with its resume phase. The paused record identifies required policy, and the approval continues to bind the original call. An approved middleware question is reusable only at the same bound link, call and equivalent question. A component can keep the same immutable artifact ticket across the wait. A fresh ticket changes the question. A newly required question refuses the resumed call. A later ordinary call can ask the person again.

Keep credential consent checkpoints in trusted storage because the resume relies on them for the suspended arguments and the original gate record.

A host can use `resumeToolResult` after `pauseHere` to report content and a tool status. Only the issued object opts in. Ordinary answers, including JSON copies, carry no declaration. The same outcome rules as direct dispatch apply to the answered call, and the remaining unexecuted siblings keep their separate records.

## An answer that was not taken leaves the question open

`handler.ts` hands every error to `openQuestion.ts` · `throwFromAnsweredStep`; the arguments' own ask, which `../batch/execute.ts` resumes, does the same. Until the leg's answer is taken (`core/answerConsumption.ts`) the error refuses the answer through the engine's `refuseAnswer`: `resume()` rejects with it wherever the agent is mounted, and the same checkpoint can be answered again. Why it matters: since FootPrintJS 17 a plain throw after an answer is a failed step, and a `Parallel` that accepts failed branches would go on past a question nobody answered. Once the answer is taken, an error is the step's own.

One limit on FootPrintJS 17: the engine runs the mappers on the way to the step again, and with them the app's `pipeVia()` of a `Sequence` or `join` of a `graph()`. When such a function throws during `resume()`, this step is never reached and nothing can refuse the answer. A `Parallel` that accepts failed branches then goes on without that branch. The tool does not run, and the merge is told that the branch failed.

## A saved pause that takes no decision runs its call once

An answered check-in or ask spends its request before the call. A missing detail and a sign-in take no decision, but the call they wait for runs as soon as they are answered, so `answerOnce.ts` spends the record each of them carries (`core/answerRecord.ts`) in the same ledger. When, exactly:

- **A missing detail:** when an answer to its question is accepted, before the batch runs or the library asks again (`../batch/execute.ts`).
- **A sign-in:** at the last moment before the waiting tool runs, after its credential was issued (`../execution/resumedInvocation.ts`).
- **A sign-in answered with a "no"** (`approved: false`): as soon as the step reads it, before the tools are listed or the call is checked (`declineSignIn`). So a "no" is final, also when the resume fails after it or the findings check refuses the call: "I signed in" is refused then, and the call never runs.
- **A sign-in that is not done yet, or cannot be checked** (the credential provider failed): not used. Nothing ran and nothing goes on, in a flow too. See the next section.
- **A sign-in whose call a permission refused, for an agent that runs by itself** (or the tool changed meanwhile): not yet. Nothing ran, so the pause stays open. Only the last question, right before the tool starts, comes after the sign-in was used: a call refused there is over. When the model calls the tool again, a sign-in that is still good is used without a new question. When the model calls another tool first, the pause is used up before the first call of that batch (`useOpenSignIn`). Resuming the first pause after that would run the later calls twice.
- **A sign-in whose call a permission refused, for a member of a flow:** when the waiting call is over, because the flow goes on to its next step (`goOnFromSignIn`). Resuming the first pause after that would run the next steps twice, whatever the model did. The sign-in is asked for again when the model calls the tool again, or in a new run, which runs the whole flow again.
- **A call that the findings check refuses on the resume** (`.findings()` was switched on after the pause, and the stored call's findings data is not accepted): the approval or the decline is spent before the run goes on without the call, and a sign-in follows the two rules above (`useAnswerOfRefusedCall`). Before this rule a flow around the agent ran its next step on every resume of the same pause.

A sign-in pause that this process knows was used is refused before its credential is asked for (`refuseUsedSignIn`), so nobody is sent to sign in for a pause that no sign-in can continue. A record that is there but cannot be read is refused at once, too (`'request-not-recorded'`). Only a pause without any record is an older one, answered as before and not counted.

## A sign-in that is not done yet is asked again

A sign-in question is over only when its call can go ahead, or when the person says no. Resumed before that, no tool runs, no model is called, and a flow does not reach its next step, which can be a payment. `../execution/resumedCredential.ts` ends the leg with an error, and `core/signInStillOpen.ts` turns that error into the same question with the provider's new link, at the runner whose `resume()` was called. An app that resumes a chart with its own `FlowChartExecutor` has no such runner: its `resume()` rejects with `ERR_SIGN_IN_STILL_OPEN`, and the pause it holds stays open. When the provider fails, `resume()` rejects with `ERR_SIGN_IN_NOT_CHECKED` (in a `graph()`, on the `cause` of its error), and the pause stays open.

Two limits. An app's own `pipeVia()` of a `Sequence` or `join` of a `graph()` runs again on every resume, also on one that came too early. And only the sign-in's own question works like this: when a check-in or an `ask` is approved and the call then needs a sign-in, the approval is used already and this step cannot ask a second question, so the model reads the refusal as before, and a flow goes on to its next step. It is the same after a missing detail.

## The plain door marks a person's typed answer

The plain door lands the answer to a tool that already entered. The next tool entry uses the ordinary dispatch gates.

`plain.ts` · `resumePlain` is the one writer of `LLMMessage.answersAsk`. It stamps `{ requestId }` only when this run's `Agent.resume` accepted the answer to the typed ask this run raised (`ToolCallsHandlerDeps.answeredAsk`) and the value handed to the door is that answer (`tools/typedAnswer.ts` · `isAnswerTo`). Why: any tool can return an `input_received`-shaped result, so every reader of "the person typed this" (`tools/typedAnswer.ts` · `landedTypedAnswer`) counts only a marked message. Every other value this door lands (an `askHuman` reply, a page's frontend-tool result, a string shaped like an answer) lands unmarked, as the tool's result.

```ts
// agent.resume(checkpoint, { requestId, values: { due: '2031-05-05' } }) lands:
{ role: 'tool', toolCallId: 'c1', toolName: 'ask_due', content: '{"status":"input_received",…}', answersAsk: { requestId } }
// agent.resume(checkpoint, '{"status":"input_received",…}') on a pauseHere() pause lands it without answersAsk.
```
