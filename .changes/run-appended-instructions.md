---
type: added
---
**`RunConfig.appendedInstructions`: per-run system text that keeps the prompt cached.**
`.configure()` can now return `appendedInstructions`, text for this run only that the system prompt carries LAST, after the base prompt and every injected piece. Use it for what changes from one run to the next but not within a run (the request being answered, a routing decision, the viewer's state). The stable text in front of it is the same bytes on every run, so it stays the cached prefix, and the run's own calls still reuse the whole prompt through the conversation breakpoint. Putting such text in `instructions` replaces the base prompt and puts it at the front, so every run rewrote the whole cached prompt. The run records the text it appended (`resolvedAppendedInstructions`), redacted with the rest of the context under a redaction policy.
