**Lens** — serve a single settled reply under the current display policy.

# Delivering an answer

Use [the chat example](../../../examples/features/153-settled-answer.ts) with a dedicated Agent. The host owns the invocation, access decisions, progress channel and delivery receipt. Give the reader one fresh run or resume. Reuse the handle on reconnect. For persistent retries, reserve the message ID atomically in your own store and record whether it was displayed.

The reader waits for settlement, compares the latest assistant message and retained validation with the live result, then checks permission again. Do not forward raw tokens, tool arguments, exceptions or turn-end content to chat. The typed return value remains available to the authorized host. Only the plain text of a verified or review decision belongs in the answer bubble. Keep review warnings visible. Authorized settled prose requires a separate explicit review callback. It never earns verified status.

Use strict mode when every requested value must be supported and displayable. Both modes preserve validation refusals. Neither mode grants a lookup, bypasses redaction or infers which facts a person intended. Use the [delivery tests](../../../test/answer-validation/delivery) for aborted runs, stale messages, split drafts, redacted checks and ambiguous requests.

## Reuse one answer across destinations

[Guarded turn](../../../examples/features/guarded-turn.ts) installs a fresh plan before starting the model. Import `guardedTurn` from `agentfootprint/observe`. A trusted builder supplies the schema, claims and tools. The host supplies scoped comparisons and live permissions. A second requested-fact policy is rejected. Use a separate turn for a different question or a new paraphrase.

Only `answer`, `summary` and `handoff` can read this handle. Each gets one use, including an aborted or denied attempt. Simultaneous readers share a single invocation. A summary here is a projection of the same checked facts. An optional `priorAction` carries one authenticated action claim and its own recipient grant. Earlier corrections and defenses retain their source. Unknown action history lowers the result to review or withholds it in strict mode. Permissions must be synchronous, repeatable and valid for the same subject, recipient and request revision.

A raw run, event subscriber or custom renderer bypasses this surface. Expose only the guarded reader. Its text stream yields at most one final message. A status-only result yields no text. Use the existing single-reader adapter when the host must own pause and resume or a different preconfigured verification plan.

## What was checked

Add `whatWasChecked: { allow, sourceLabel }` to either handle. After delivery, use `channel.notes()` or `turn.notes(surface)`. These return read-only plain-text lines, or `undefined` when hidden. The host supplies a synchronous `allow(surface)` for extra detail and may supply public source names with `sourceLabel(field, surface)`. Only label sources authenticated for this turn. Recheck all grants whenever the panel opens.

No extra call is needed. The same run, answer bytes, validation report, visible fields and recipient access must still agree. A primary match under dispute requires review even when the comparison is private. Strict mode withholds it. The recipient may copy the answer alone without losing its qualification. See [the guarded example](../../../examples/features/guarded-turn.ts) and [permission tests](../../../test/answer-validation/delivery/notes.test.ts).
