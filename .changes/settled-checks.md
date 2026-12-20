---
type: breaking
---
**Settle default answers before streaming them.** With STAND on, the provider's draft text, tool preambles and retry fragments stay off the answer stream. A streaming provider emits the accepted reply in one message. Ordinary prose checks flag common unverified claims about tool activity and missing data. A match to a disputed or uncorroborated primary reading no longer earns Known. Review mode preserves the authorized reading with its limitation. Strict delivery withholds it.

**Migration:** Use tool progress for live feedback and read the final answer from a settled reader. Consumers that count provider tokens should use provider usage. In a trusted diagnostic harness, explicitly disabling the answer layer permits raw streaming only when no other policy holds drafts. Audit any consumers that previously relied on preambles or on draft content in call events.

**Optional What was checked notes** give each authorized destination a separate view of the checks. Warnings stay in the reply even when the notes are off.
