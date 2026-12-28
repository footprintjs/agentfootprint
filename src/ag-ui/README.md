**Lens** — one run served to an AG-UI reader: the record's events, translated
into the AG-UI protocol's events and framed for the wire.

## What it reads / what it writes
- Reads ONE run's typed events as the record serves them — what every
  listener receives, the placeholder wherever a redaction policy selected a
  value — and how the run settled (`hosting/protocolAdapter.ts` ·
  `RunSettlement`).
- Writes AG-UI 1.0 events (`types.ts`): `serializer.ts` builds them,
  `framing.ts` frames them with the official `@ag-ui/encoder`, an optional peer
  loaded only when a framing is built.
- Never reads the run's live values (`core/runnerLive.ts`), its state or its
  snapshot. Nothing a policy hides can reach an AG-UI event, at any depth.

## Record projection and explicit host delivery
In the default projection every value comes from a served event, from the record's
address (`runtimeStageId`, `subflowPath` — never selected by a policy), or from
the AG-UI request's own ids. The record's own `runId` is never written (it
counts every run the process made); a failed tool call's result is the fixed
words unless the app chose `toolErrors: 'served'` ("The tool failed.", or "The
call was not executed." for a call that never reached its tool, read by the one
reader `semantics/toolRan.ts` · `toolRanOf` — `toolResultWords.ts`); a tool's progress `payload`
goes out only when the app lists it. Every id is minted
by `ids.ts` from that address under the request's `runId`: injective, and of the
same form with or without a policy. The page chooses that `runId` and may repeat
it, so the ids a page answers (a question's and a tool call's) also carry a part
the server made: an answer to an earlier one is refused by name
(`test/ag-ui/repeated-run-id.test.ts`). The other ids are unique across a thread
only when the page names each run differently.

The standing-host bridge separately opts into `delivery: 'host'`. Candidate
assistant text at every depth and nested answer results wait for the host's
authorized `complete(output)`; this is the same caller-facing delivery boundary
as its existing wire, not a claim that the record served that output. The
request-local `HostReply.custom` similarly publishes app-authorized data through
the adapter's allow-list and field projection. A projection must not close over
private values. Ordinary event translation still consumes served values only;
standalone defaults and redaction property tests remain unchanged.

## How a run maps
- `TOOL_CALL_ARGS` uses the tool's protected argument view when an event
  carries one. Unsupported view data shows placeholders for the argument names
  present on the event. A proposal that can change before approval is masked
  early. Its check-in interrupt reports the view of the bound call. The
  custom `toolArguments` projector applies to calls without a protected view.
- An agent turn mounted inside a composition is an AG-UI sub-agent: its
  `turn_start` opens a scope at its subflow path, and every event under that
  path carries the scope's `subagentRunId` — parallel branches have different
  paths, so their interleaved events are never attributed to each other.
- `agent.iteration_*` and `composition.enter/exit` are steps; the step's
  address rides `metadata.agentfootprint` (AG-UI 1.0 has no parent field on a
  step).
- In record-only mode, the reply comes from `stream.token` events. An answer
  that streamed nothing is written whole from `turn_end`. An agent's `llm_end.content` is a
  draft and is never written.
- In the same mode, text the library appends after the stream — the limits block
  (`.limitsTravelWithTheAnswer()`), the standing line
  (`.answerLayer({ standingLine })`) — is only in `turn_end.finalContent`, so
  the rest of that answer beyond what streamed is written at `turn_end` as its
  own message (`hosting/unstreamedText.ts`, the rule `toSSE({ format: 'text' })`
  asks too). Streamed `There are 12.` and delivered
  `There are 12.` + the line: the second message is the line. An answer that
  does not begin with the streamed text writes nothing more — nothing is guessed.
- A paused run ends with `RUN_FINISHED { outcome: interrupt }` (the question's
  text — from whichever home its kind keeps it in — nothing else of the pause's
  payload); a run paused on a tool the client runs (`awaiting: 'caller'`) ends
  with `RUN_FINISHED { outcome: success, pendingToolCallIds }`; a failed one with
  `RUN_ERROR` in fixed words — the served `error.fatal` only when it is one of
  the library's fixed sentences (`LLM_ERROR_SENTENCES`), else "The run failed."
  An answer an enforcing `.answerValidation()` withheld is a refusal, not a
  crash: `RUN_ERROR { code: 'ERR_ANSWER_VALIDATION' }` with its own fixed
  sentence (`AG_UI_ANSWER_WITHHELD`) — the host names the refusal by the
  error's class (`RunSettlement.refusal`). The settlement never hands an
  adapter the thrown value.
- A continuation is the SAME invocation: the paused translation's `suspension()`
  (ids and step names only — every scope's open calls among them, so parallel
  branches that paused together are each answered in turn) passed as `resume` re-opens the suspended sub-agents
  under their own ids and their steps, and the first result in the paused call's
  scope answers that call under its own id (a client-run tool's result is never
  written back). `RUN_STARTED` waits until the run names itself.
- An answer names the interrupt of the pause that waits (`suspension.ts`). A sign-in that is not
  done yet is asked again as a new interrupt, and the page may never receive that one. So the
  record keeps the interrupts the same call waited on before (at most 16), and while the call
  waits for a sign-in each of them answers it. An approval takes its own interrupt only.
- `CUSTOM` is an ALLOW-LIST (`AG_UI_CUSTOM_EVENTS`): progress, spend, the route,
  the answer's standing, retries — each with only the fields its projection
  picks. The rest of the record (the assembled prompt, a raw retry error, memory,
  permission and credential facts) stays off the wire unless an app lists it.
- Reasoning goes out only with `reasoning: true`.
- Pinned by `test/ag-ui/redaction.property.test.ts`: a policy's marked values never
  reach the framed wire, at any depth, even with every event allow-listed.

## A request is untrusted browser input
`request.ts` reads a `RunAgentInput` (shape, and the thread/run ids' format and
length — refused by the field's NAME, never by echoing its value) and plans the
ONE turn it may ask for, against what the server holds: only the newest user
message is conversation (the page's assistant/tool messages are its own copy and
are never read; a system/developer message is refused); an answer is taken only
for the pause the server keeps, matched to the ids its suspension handed out; a
frontend tool only by the app's name allow-list, with the APP's contract
(`frontendTools.ts` — a tool that pauses for the page, no server privilege);
`state`/`context` only through the app's validators. Identity, credentials and
redaction never come from a request: `hosting/streamHandler.ts` binds the thread
to the caller the app authenticates and builds a fresh runner per request.
Pinned by `test/ag-ui/request.test.ts`, `host.scenario.test.ts` (the official
client) and `tenants.test.ts` (two users at once).

## Three strategies around one core
`agUi()` composes a READER (a body → an `AgUiTurnRequest`; default: the body is
a `RunAgentInput`), a TRANSLATION (default `agUiSerializer`) and a FRAMING
(default `agUiSse`). Each is replaceable on its own — a gateway that sends its
own body and expects its own envelope replaces the reader and the framing.
The CORE is not a strategy: `readAgUiRequest` (an async reader is refused as the
app's mistake) copies what a custom reader
returned as plain JSON (each value read once — a getter cannot answer the check
one way and the plan another; the default reader's body is parsed JSON and is
read as it is) and runs `readAgUiRunInput` on it, then `planAgUiTurn` — the
same checks for every reader. A reader's own `WireRequestRefusal` keeps its
status; anything else it throws is the fixed `ERR_INVALID_RUN_INPUT`. A framing
keeps no per-stream state: the host hands it each frame's number in its stream
(`SseFramePosition`). The default composition's wire is pinned byte for byte
by `test/ag-ui/gateway.test.ts` against a capture taken before the split
(`fixtures/default-wire.golden.json`).

```ts
type GatewayBody = { conversationId: string; requestId: string; text: string };
agUi({
  reader: ({ body }) => {
    const b = body as GatewayBody; // untrusted: the core checks what this returns
    return { threadId: b.conversationId, runId: b.requestId,
      messages: [{ id: 'm', role: 'user', content: b.text }] };
  },
  framing: { contentType: 'text/event-stream',
    frame: (event, { sequence }) => `data: ${JSON.stringify({ event: { ...event, eventSequence: sequence } })}\n\n` },
});
```

## Files
- `types.ts` — the AG-UI events written here and the request read here,
  structural (no `@ag-ui/*` import).
- `ids.ts` — the one id grammar.
- `serializer.ts` — `agUiSerializer`, the per-run translation.
- `shownArgs.ts` — a tool call's arguments as the page may see them: for a tool
  whose argument view hides values, the view's output (`stream.tool_start.shownArgs`)
  as `TOOL_CALL_ARGS`, and the hidden names on `metadata.agentfootprint.hiddenArgs`
  of `TOOL_CALL_START` and of a check-in's interrupt.
- `framing.ts` — `agUiSse`, the framing strategy.
- `request.ts` — the reader port (`AgUiRequestReader`), the core's read
  (`readAgUiRequest` → `readAgUiRunInput`) and the turn a request may ask for.
- `frontendTools.ts` — the app's allow-listed frontend tools, as tools that pause
  for the page. A pause waits on the page only when the name of the call that
  raised it is one of those tools (`isFrontendToolPause` reads the real call's
  `toolName`, which the library writes): a server tool whose name is not a
  declared frontend tool and that puts `agUiFrontendTool` in its own pause data
  still waits on a person, and the page cannot answer it. Not covered: a server
  tool named like a declared frontend tool that the page did not enable on this
  request; the name is all the check sees, so its pause waits on the page.
- `adapter.ts` — `agUi()`, the `ProtocolAdapter` the host takes: the three
  strategies, composed.
