**Support** — the last hop of the wire: each provider serializes the
already-composed system prompt, messages and tool list into one vendor's request
shape. The transport of the Lens, not the composition of it.

## What it reads / what it writes
Reads the request `callLLM` assembled
(`src/core/agent/stages/callLLM/prepareCall.ts` · `prepareCall`);
returns content, tool calls, thinking blocks, optional replay evidence and usage.
It adds nothing by default. The opt-in citation offer is described below.
The narrowly permitted completed-turn thinking omission is explicit,
observed and persisted, never a silent context rewrite.

## The one law here
No adapter silently narrows what the model is shown. Budget failures refuse;
`provider-contract/contextWindow.ts` owns those words. Thinking replay has its own documented
protocol rule below; it is not a budget workaround.

## Adapters make one attempt
An adapter makes ONE attempt per call and never carries its own retry loop.
What it owes the caller is a typed error carrying the two fields `withRetry`'s
default predicate reads: `status` when there was one (429 and 5xx retried, other
4xx not), and `retryable: false` on a failure with no status that asking again
cannot mend — a refusal raised before any request (no key, no model), or a 2xx
answer it could not read, where a re-send may run and bill the model again. The
default predicate retries every error with no status, so an adapter that omits
`retryable: false` gets those repeated. Retry policy is composed, so it is one
policy the app can see and tune:

```ts
import { invokeModelGateway } from 'agentfootprint/providers';
import { withRetry } from 'agentfootprint/resilience';

const provider = withRetry(
  invokeModelGateway({
    baseUrl: 'https://llm-gateway.example.com/bedrock',
    apiKeyHeader: 'api-key',
    apiKey: { 'us.anthropic.claude-haiku-4-5-20251001-v1:0': haikuKey },
    model: 'us.anthropic.claude-haiku-4-5-20251001-v1:0',
  }),
);
```

## A cancelled call stops consuming
Every adapter honours `LLMRequest.signal` for the WHOLE call, streaming and not,
through the one owner of the rule, `lib/abort.ts`. The cost of getting it wrong
is real money: a run that times out or is aborted locally used to leave the
remote generation running, and billing.

1. Refused before anything is sent when the signal has already fired.
2. Handed to the request itself: the SDK's request options (`{ signal }`;
   Bedrock's `{ abortSignal }`; Gemini's `config.abortSignal`) or `fetch`.
3. Every wait raced against it (`untilAborted`, `abortableIterable`,
   `bodyChunks`), so a transport that ignores its signal still cannot hold the
   call, and a stream is CLOSED on abort: the SDK stream's own close, or the
   fetch body cancelled.
4. A response or chunk that lands after the abort is refused with the abort,
   never returned as an answer. The caller's own `reason` comes back as the
   error, never wrapped as a provider failure, so nothing retries it.

The agent (`callLLM`), `LLMCall`, the summarizers, the extractors and the merge
step stamp the run's signal onto every request (`callUnder`), and it carries the
run's deadline too (`RunnerBase · runSignalOf`). The decorators never
retry, fall back from or count against a breaker a cancelled call.

```ts
const controller = new AbortController();
const pending = agent.run({ message: 'summarize the incident' }, { signal: controller.signal });
controller.abort(new Error('user left')); // the in-flight request is cancelled; run() rejects with that error
```

A new adapter is not done until it passes the shared conformance in
`test/adapters/conformance/abortConformance.ts`; the listing test fails while a
factory in this folder has no rig there.

## One body, several transports
The Anthropic Messages body (`system` top-level, content blocks, `tool_use` /
`tool_result`, thinking, cache markers) and its SSE event assembly have ONE owner:
`anthropicMessagesWire.ts`. An adapter that puts that body on another transport
adds only its framing (URL, headers, `model` field or path, SSE line format) and
decides whether a malformed streamed tool argument refuses the whole response:
`invokeModelGateway` does. `anthropic` and `browserAnthropic` instead retain a
finite `argumentsFailure` with a non-executable placeholder. The shared
`anthropicToolArguments` owner checks completed raw argument fragments at their
original block index, before SDK partial-JSON repairs can authorize execution.
A call without any input streams zero-byte argument fragments and no JSON, where
the same call without streaming carries `input: {}`. So zero bytes represent `{}`
for a unique tool whose object schema requires nothing: no `required` name, and only
keywords that are known to allow an empty object. `minProperties`, `anyOf` or a word
this reader does not know may forbid it.
The observed input and final input must both be empty objects, every block must
close before the final stop, and the stream and final message must agree on a `tool_use`
stop. Whitespace and partial JSON still go through the normal parser.
Failure history is an explicitly lossy text recovery projection, not an exact
replay of empty input; active signed-thinking safety remains unchanged. Pinned by
`test/adapters/unit/BrowserAnthropic.sharedWire.byte-identity.test.ts`.
`anthropic()` (the SDK adapter) builds its whole body through the same
`buildMessagesBody` — it once kept a private copy of the messages mapping, and a
fix to one missed the other; a private copy of the body would have done the same
to the thinking rule below.

An internal observer can pair a source message with the exact tool-result block
that this projection emits. `anthropicToolResultLocations.ts` then reads the
final message and block coordinates in a bounded scan. Coalesced sibling
results can share a provider call ID and contain identical text, so neither
value establishes identity. Unobserved blocks and rewritten copies carry no
pairing.

The Anthropic SDK adapter uses this pairing for opt-in citation offers on plain
requests. It appends a separate uncached system block after the existing cache
markers are applied, and binds its offer only to the completed response. A
stream that does not return a terminal response binds nothing. Requests with
thinking or a retained thinking prefix keep the original request layout and
replay binding.

## Thinking: one shape per MODEL, declared in one table
Claude models disagree about a thinking request, and the wrong shape is a 400 on
every call: 4.7 and later reject `{ type: 'enabled', budget_tokens }`, 4.5 and
earlier reject `{ type: 'adaptive' }`, the 4.6 models take both, and Claude 3
before 3.7 cannot think. `anthropicModels.ts` holds the ONE model-facts table
(with `ANTHROPIC_THINKING_MODES` derived from its thinking column).
`anthropicThinkingWire.ts` holds the one translation (`anthropicThinkingPlan`),
called by `buildMessagesBody`. Each Anthropic adapter
builds ONE mode function (`thinkingModeWith` — its `thinkingMode` option for an
id the table cannot read, else the table), declares it as
`provider.thinkingMode` AND hands the same function to `buildMessagesBody`, so
what the agent checks at build and what reaches the wire cannot disagree. A
request names an INTENT (`thinking: { budget }`) and the adapter sends the shape
— which is also why `withFallback` needs no thinking logic: each side maps the
same intent to its own model.

- `'budget'` → `{ type: 'enabled', budget_tokens }`, the budget a whole number ≥ 1024.
- `'adaptive'` → `{ type: 'adaptive', display: 'summarized' }`, no budget (it
  only keeps `max_tokens` above itself). Also the answer for an UNKNOWN id: every
  Claude model since 4.7 is adaptive, so a new one thinks instead of failing —
  and an opaque id (an alias, a profile ARN) behind a budget-only model is
  declared with the adapter's `thinkingMode` option.
- `'none'`, a non-default `temperature`, a forced tool choice with a budget →
  `UnsupportedThinkingError` before anything is sent, `retryable: false`.

Ids are read from their `claude-` onward and a family claims only a date,
`-0`, `-latest`, `-v1:0`, `@date` or `[…]` after it — never a version number,
so `claude-opus-4` does not claim `claude-opus-4-5`. A new model is one row.

```ts
anthropicThinkingMode('us.anthropic.claude-sonnet-4-5-20250929-v1:0'); // 'budget'
anthropicThinkingMode('claude-opus-5-5'); // 'adaptive'
anthropic().thinkingMode?.('anthropic'); // its default model's mode
```

## Replay: one protocol owner, real runtime observations

`anthropicThinkingReplay.ts` checks local evidence at the selected adapter, not
at an unused fallback. `anthropicReplayLayout.ts` preserves exact content order
without storing a second copy; `anthropicMessageProjection.ts` owns normalized
messages-to-wire conversion. SDK and fetch replies use the same response mapper.
Unknown provenance is unknown, not a signature-authentication failure.

The layout also keeps the Messages API's inert block metadata: absent, `null`
and empty `citations` are distinct; `caller: { type: 'direct' }` and an explicit
`toolset_name: null` survive normalization and JSON checkpoints. It stores none
of the text, tool arguments or signatures a second time. Capture and restoration
share the same narrow metadata reader, and the existing full-content digest
checks the result. Populated citations, server-tool callers, named toolsets and
unknown fields are still unsupported: they remain witnessed content loss, not
a reason to bypass active-turn safety. See the official
[Messages block types](https://github.com/anthropics/anthropic-sdk-typescript/blob/main/src/resources/messages/messages.ts)
and [tool caller distinction](https://platform.claude.com/docs/en/agents-and-tools/tool-use/programmatic-tool-calling).

A witnessed unfinished tool turn keeps its signed content intact. A locally
proven mismatch raises `UnsafeThinkingReplayError` before sending. A witnessed
completed turn can lose invalid thinking: `onReplayPrepared` tells the run before
transport, `replayHooks.ts` persists the retirement and emits a typed event for
each block. The receipt annotation says **prepared**, not sent or accepted;
`servedAt` names the downstream gap. A final reply with no thinking still carries
completion evidence. Checkpoints keep that JSON evidence, not a closure registry.

The binding a reply carries (`anthropicThinkingReplay.ts · thinkingReplayBinding`)
digests the conversation as the library sent it, BEFORE the cache marks. The
check re-projects the history with no marks, so it must: a mark turns a string
turn into a one-block array (`anthropicCacheWire.ts · applyCacheMarkers`), and a
binding of a body whose mark rewrote a string turn never matched on a bound
model, so default caching stopped every thinking-and-tool agent at its second
call (r3-59-adapters-llm-1). A mark that fell only on the system prompt, the
tools or a turn that was already an array changed nothing: those bindings
matched before and still do.
For example, a first call `[{ role: 'user', content: 'What is k1?' }]` goes out
marked as `[{ type: 'text', text: 'What is k1?', cache_control }]`, and its reply
is bound to the plain string. Pinned through a real agent in
`test/thinking/replay-with-default-caching.test.ts`, with records saved before
the fix.

No beta header or server drop policy is installed. The rule follows Anthropic's
[tool workflow](https://platform.claude.com/docs/en/build-with-claude/thinking-tool-workflows)
and [preserved-thinking](https://platform.claude.com/docs/en/build-with-claude/preserved-thinking)
contracts; the user-facing guide names the recovery path and limits.

## An empty assistant turn never reaches the wire
`anthropicMessagesWire.ts` · `toAnthropicMessages` DROPS an assistant turn with
no thinking, no text and no tool calls (index map `-1`, like a system message).
The API accepts empty content only on a final prefill; mid-history it is a 400
that no retry can mend. The library sends no prefill. The neighbours may now
share a role — the API combines consecutive same-role turns.

```ts
toAnthropicMessages([
  { role: 'user', content: 'hi' },
  { role: 'assistant', content: '' }, // dropped
  { role: 'user', content: 'still there?' },
]); // → two user turns, no `content: ''`
```

## The adapter declares the stated wait; resilience never parses
A throttled response states how long to wait. The adapter that can see it puts
it on its error as `retryAfterMs` — `retryAfter.ts` · `retryAfterMsFromError`
reads `retry-after-ms` / `Retry-After` for `anthropic()`, `openai()` and
`bedrock()`; `invokeModelGateway()` also reads its gateway's "Try again in N
seconds" body. `withRetry` waits at least that long (resilience/README.md).

## `invokeModelGateway({ timeoutMs })` — a deadline per wait
Bounds the response headers, a `complete()` body, and EACH stream read (first
chunk, then every gap — a stream that keeps talking is never cut off). A miss
aborts the request and raises `reason: 'timeout'`, `retryable: true`; the
caller's `req.signal` still wins. Omitted: the fetch gets exactly `req.signal`,
as before.

```ts
invokeModelGateway({ baseUrl, apiKeyHeader: 'api-key', apiKey, model, timeoutMs: 30_000 });
```

## Files
- `AnthropicProvider.ts`, `OpenAIProvider.ts`, `BedrockProvider.ts`,
  `GeminiProvider.ts`, `OllamaProvider.ts`, `FoundryProvider.ts`,
  `FoundryLocalProvider.ts`, `MockProvider.ts` — one vendor each.
- `BrowserAnthropicProvider.ts`, `BrowserOpenAIProvider.ts` — zero-dependency
  browser variants.
- `InvokeModelGatewayProvider.ts` — Anthropic models behind a gateway that
  forwards the Bedrock InvokeModel operation with an API-key header (fetch, no SDK).
- `anthropicMessagesWire.ts` — the Anthropic Messages body, response mapping and
  stream assembly, shared by the two fetch adapters above (and the body by
  `anthropic()`).
- `anthropicModels.ts` — the one table of thinking, forced-tool and
  structured-output facts. New forced-tool refusals require complete recognized
  model IDs; the thinking column preserves its established permissive alias
  lookup for compatibility. The `nativeOutputSchema` column says which models
  take `output_config.format` (`.outputSchema(s, { strategy: 'native' })`):
  the families the structured-outputs page lists; an id the table does not know
  is read as the newest generation and takes it (the thinking precedent), and a
  listed-as-older family is refused before sending. `anthropic()` and
  `browserAnthropic()` declare it; the gateway and Bedrock do not, and
  `buildMessagesBody` refuses a format for an adapter that did not declare it.

  ```ts
  import { anthropic, nativeOutputSchemaFor } from 'agentfootprint/providers';
  nativeOutputSchemaFor(anthropic(), 'claude-haiku-4-5'); // true
  nativeOutputSchemaFor(anthropic(), 'claude-opus-4-1'); // false — refused by name
  ```
- `anthropicThinkingWire.ts` — the translation of `LLMRequest.thinking` onto the body.
- `retryAfter.ts` — the one reader of `retry-after-ms` / `Retry-After`, for the
  `retryAfterMs` an adapter declares.
- `../../provider-contract/contextWindow.ts` — `ContextWindowExceededError`: the
  budget refusal, named (the port's, so the run checkpoint reads it too).
- `anthropicCacheWire.ts`, `azureUrl.ts`, `googleGenAI.ts`, `createProvider.ts`,
  `wireManifest.ts` — shared client/URL/cache helpers and the read-back of what
  actually crossed the wire.

## Bedrock cache-table maintenance

`bedrockModels.ts` was verified on 2026-10-19 against [AWS’s caching guide](https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-caching.html) and model-card Programmatic access lists. To add a model, verify its exact ID, checkpoint fields, maximum points, minimum prefix, TTLs and each allowed geography profile in those official sources; update the one table and its tests together. Unlisted IDs and unverified profiles fail closed. Do not infer support from a family prefix or suppress checkpoints using a token estimate.

For `outputSchema`'s default `strategy: 'auto'`, Anthropic and browser Anthropic expose `supportsAutoNativeOutputSchema(model)` using the existing strict model-family lookup. Unknown or opaque aliases return false, and supported default-model shorthands are resolved before lookup. Explicit `strategy: 'native'` keeps the existing unknown-model policy; use `strategy: 'instruct'` to retain the previous generation strategy. No HTTP error retries a request without its format.

For native structured output, both `anthropic()` and `browserAnthropic()`
check the provider's stop against the content blocks. Only `tool_use` can
authorize a tool turn. A refusal discards all content and attached calls, even malformed blocks, and remains
terminal even when the host retries errors. A cutoff remains visible to the
typed Agent. If a transport fails after the refusal, observed counters can
accompany that refusal without a final usage attestation. Missing counters
block automatic replay and leave usage unknown. Cancellation still wins.
Streams must witness the message start, closed blocks, a matching
stop reason and the terminal event. A preview or a repaired SDK reply alone
cannot establish completion. Native text must be a string before assembly.
The browser accepts CR, LF and CRLF separators across reads, skips comment
frames and uses the payload type when a relay omits an event name.

Direct adapter callers should validate JSON and the field contract before using
a `stop` response with no tools. For automatic typed delivery see
[native structured answers](../../core/agent/runtime/typedOutput/README.md).
