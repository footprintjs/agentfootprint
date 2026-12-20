**Mixed** — parse and settle the existing typed-output contract.
`owner.ts` is the **Fold** that parses accepted data and the **Trace** that
files the existing fallback facts through the admitted invocation.

## Native structured answers

Use `.outputSchema(parser, { strategy: 'native', jsonSchema })` and `runTyped()`
when the provider must constrain the answer. The default `'auto'` chooses
native generation only for a supported model and a usable schema. The host
parser must still check every field and application constraint.

The direct Anthropic adapter sends `output_config.format` on both transports.
A matching `tool_use` turn can run tools before the final answer. Only a
completed `end_turn` is eligible as an answer. A refusal or cutoff fails
even when the text looks complete. The SDK's final message supplies the
answer for a stream. Token events are previews.

Stopping at a budget limit cannot turn an outstanding tool request into
an answer, even when that request contains valid JSON. The same rule
applies to a final wrap-up call. Schema retries require a remaining
iteration and respect a halting cost limit. An earlier failed attempt
remains in the history when a skill nudge leads to a valid final answer.

For native answers, Route checks the original JSON before a host parser can
collapse duplicate keys or round values. The same rule covers a middleware
rewrite. `runTyped()` honors that decision before trying the configured output
fallback. `run()` can return raw text. Parsing a standalone string cannot
establish a provider stop or an attempt count.

`owner.test.ts` covers typed settlement. `test/core/native-answer-admission.test.ts`
exercises both SDK paths, tool calls, malformed replies and recovery.
