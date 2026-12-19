**Lens** — serve a single settled reply under the current display policy.

# Delivering an answer

Use [the chat example](../../../examples/features/153-settled-answer.ts) with a dedicated Agent. The host owns the invocation, access decisions, progress channel and delivery receipt. Give the reader one fresh run or resume. Reuse the handle on reconnect. For persistent retries, reserve the message ID atomically in your own store and record whether it was displayed.

The reader waits for settlement, compares the latest assistant message and retained validation with the live result, then checks permission again. Do not forward raw tokens, tool arguments, exceptions or turn-end content to chat. The typed return value remains available to the authorized host. Only the plain text of a verified or review decision belongs in the answer bubble. Keep review warnings visible. Authorized settled prose requires a separate explicit review callback. It never earns verified status.

Use strict mode when every requested value must be supported and displayable. Both modes preserve validation refusals. Neither mode grants a lookup, bypasses redaction or infers which facts a person intended. Use the [delivery tests](../../../test/answer-validation/delivery) for aborted runs, stale messages, split drafts, redacted checks and ambiguous requests.
