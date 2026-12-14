**Fold** — "Explain this answer": one answer's recording read back as fixed,
vouched sentences a person can follow.

`accountForAnswer(recording, declarations?, { runId? })` reads ONE answer's
recording and returns a typed **answer account**: the facts the record holds,
each with **who vouches for it** and **where it lives in the record**, and a
fixed set of sentences rendered from those facts by a closed, versioned template
table. It is a pure read-time Fold over the Trace — no clock, network, model or
randomness; the same inputs give the same bytes; it never writes into the run.

An allowed result rewrite retains the original read's declared limits. Its
replacement has its own result shape and declarations. `facts.calls[].rewrittenBy`
optionally names the final changing after-tool rule from the existing decision
ledger, bound to the call occurrence. An unnamed, redacted or unbound rule stays
unnamed; no earlier name is substituted. This adds no warning reason or value.

```ts
import { accountForAnswer } from 'agentfootprint/observe';

const account = accountForAnswer(
  recording,
  {
    skills: { 'array-inventory': { label: 'array estate report' } },
    tools: { powerstore_get_volumes: { rowsAt: 'volumes' } }, // where a wrapper result keeps its rows
    routing: { appDecides: true },
  },
  { runId: storedArtifact.meta.origin.runId },
);

account.summary.sentence.text;
// "An empty result that did not declare what it searched, from powerstore_get_volumes
//  in an earlier answer (at least 1 answer back), was in front of the model when it answered."
account.summary.sentence.source; // 'app' — only the app's `rowsAt` made that result "empty"
```

That is fixture A — the real `recording-turn2.json` — and its whole account is
pinned in `test/answer-account/golden/turn2.A.txt`:

| row            | a line it prints                                                              | voucher                       |
| -------------- | ----------------------------------------------------------------------------- | ----------------------------- |
| You asked      | “what applications are running on powerstore SHPSTRPLPCL003”                  | person                        |
| It understood  | The library's routing picked the array estate report skill (array-inventory). | library (the label part: app) |
|                | The app's scoring put it first: 1 against 0 for every other skill.            | app                           |
| It checked     | get_array_inventory says it checked: • …                                      | tool:get_array_inventory      |
| It found       | get_array_inventory looked for a VM disk … and reported no matching results.  | tool:get_array_inventory      |
| How sure       | Not sure — the record holds 2 reasons this answer may not stand: • 1 call declared ground it did not check or can never cover. • 1 call declared that nothing matched. | library |
| Anything wrong | 1 of the 3 checks could not be run on this record.                            | library                       |

The "How sure" row opens with the answer's STANDING — the one fold,
`core/agent/assessment/assess.ts` · `assessAnswer`, over the recording's
committed state: known · consistent with the record · not sure (each reason a
line, counting CALLS — one `coverage(absent(…))` files two rows and is one
call) · ask · not assessed. The account also uses recorded declaration events
to pair committed rows with calls. State supplies the declarations and reasons
in both reads. The state-only assessment can leave a row unplaced that the
account can place from its events. Two cases are settled before the
fold, and they are the only ones the row settles itself:

- the run PAUSED (any kind — a typed input, `askHuman`, a check-in, a middleware
  ask): the fold reads it from the committed state the pause leaves
  (`pausedToolCallId`), so the row says "Ask — …", the word
  `agent.assessment()` says;
- the record shows NO answer and no pause (no `turn_end`: the run threw, a rule
  stopped it before it answered, or the recording ends early): the row says
  "How sure cannot be told: this record does not show the run giving an
  answer." — no standing is folded for an answer that does not exist
  (`agent.assessment()` resolves to `undefined` there).

**Which calls, from one owner.** A reason's line counts the calls behind it off
the reason's own `source` — the fold's one answer to "what does this rest on"
(`core/agent/assessment/sources.ts` · `reasonSourceOf`), the same calls the
standing line names and the limits block marks — never a second derivation
here. A line the answer layer appended that named calls in the app's words (a
tool's `displayName`) is found again from the record: the words ride
`turn_end.standingLineNames`, the calls are the fold's, and the line is rebuilt
whole (`facts/standing.ts` · `appendedStandingLine`; words the record does not hold in
full and the line is not claimed).

```ts
// the line said 'Not sure — loading the attached data reported no matching results.'
accountForAnswer(recording).answer.value;            // the model's own words, the line split off
accountForAnswer(recording).facts.limitsBlock.value; // 'Not sure — loading the attached data reported no matching results.'
```

Fixture A was reduced before the fold existed: its state keeps `history` but not
`coverageDeclared`. The fold never rebuilds that row from the events, but the
absence envelope the model read is still in the committed `history`, and a call
with no row is read off its bytes — so the reduced record reads what the full
one does (`test/core/agent/assessment/fold-real-record.test.ts` pins both).
Every result — here and in the standing — is read by the ONE emptiness reader,
`core/agent/emptiness.ts` · `readEmptiness`. They differ in one place,
named: for this run's calls "It found" holds the door the EVENTS are, so an
envelope a tool returned as JSON text that the run never recognized is "returned
a result" there, while the standing — which holds a door only where a committed
coverage row is — reads the envelope (it may over-report; it never hides).

**Rows that travel by reference are counted from their ticket.** When the app's
projection moves a declared rowset into the artifact store and leaves the
dataset ticket in its place (`{ ref, kind, rows, sourceField }` under
`datasets[<key>]` / `dataset` — `semantics/coverage/README.md` § 6), the reader
counts the ticket's `rows` for the key the app declared. Take 4 of the demo video:
`pscale_client_health` with `rowsAt: 'rows'`, its 2 rows ticketed —

```ts
// test/answer-account/ticketed-rows.test.ts
rowText(account, 'found');      // [..., 'pscale_client_health returned 2 items.', ...]
account.facts.calls[0].countedAt; // '/result/datasets/rows/rows' — "show me" points there
account.summary.tone;           // 'ok' (it was 'unknown': "its shape is not declared")
```

What cannot be counted is said for what it is, never "not declared" of a
declared key: a ticket with no count, or the library's own placement ticket
(`unreachable.empty.uncountedTicket` — "it reached the model as a ticket to the
artifact store, and the ticket does not say how many rows it holds"), and a
declared key that holds no list and no ticket (`unreachable.empty.noList`).

For recordings filed in parts, the [opt-in incremental input](../recorders/observability/accountEvidence/README.md) runs through this same account and show-me reader. It preserves event ordinals and recomputes the result under the current host declarations.

## The laws

1. **Every sentence carries its template `id@version` and the voucher of its
   WEAKEST truth-deciding input** — `person` > `library` > `tool:<name>` >
   `model` > `app`. A declared label is presentation: it is its own part with
   its own voucher and never moves the sentence's (`render.ts` · `sentenceSource`).
2. **A missing fact says "not recorded" or "cannot be told" — never a guess.** A
   claim of ABSENCE needs proof: "the decided skill was not given" requires every
   system-prompt composition of the run to be recorded and complete
   (`facts/understood.ts` · `deliveryComplete`); otherwise the check is
   unreachable, never a signal.
   **A resumed leg reads the part before the pause from what its record
   carries** (`facts/pausedLeg.ts` · `readPausedLeg`): the recording holds that
   leg's events only, but also the state the run PAUSED with
   (`snapshot.initialState`) and the committed state after it — so each call
   answered before the pause is listed with what came back (its message in
   `history`, by the one emptiness reader) and what its tool declared (its
   `coverageDeclared` rows), and the checks judge them like this leg's calls.
   The ROUTING verdict is read the same way (`facts/understood.ts` ·
   `routingVerdictOf`, the one reader): RouteTurn commits `turnRoute` and the
   scorer's `entryScores` before the loop, so "It understood" names it from
   the paused state, with the "before the pause — read from the state" chip,
   and check 1 runs. What is NOT recoverable is said, and only that: that
   part's other events — what was in front of the model then, whether a call
   then failed or was refused (`wrong.beforePause.held.events`,
   `summary.resumed.held`). "The routing happened before the pause and is not
   in this record" is printed only when the state holds no verdict either, and
   "what happened before the pause is not in this record" only when the record
   holds no paused state (an older or trimmed recording). If the final history
   no longer begins with the paused history, the account says it cannot match
   the earlier tool results. The checks that need them are unreachable, and
   any routing verdict held by the paused state remains readable.

   ```ts
   // a resumed `.time()` leg: the person confirmed "6:25 to 6:45 AM" (test/answer-account/paused-leg.test.ts)
   account.rows.find((r) => r.id === 'found')!.lines.map((l) => l.text);
   // ['pscale_client_health returned …', 'Before the pause, cluster_lookup returned 1 item.']
   account.summary.sentence.text;
   // '… This answer continued after a pause; this record holds the state the run kept
   //  from before it, not that part's events.'
   ```
3. **Templates output typed text parts, never HTML** (`text` / `code` / `quote` /
   `label`), filled non-recursively: a value is never re-read as a template.
4. **Own run only.** Events are kept by `bridge/eventMeta.ts` · `eventBelongsToRun`,
   keyed on the agentfootprint run id — `options.runId` (the stored artifact's
   `meta.origin.runId`), else the recording's `run_configured`, else the
   `turn_end` owner; never `snapshot.runId` (another id space). With no id at all
   the account reads everything and says so (`scope.unfiltered@1`).
   The account names the run by its run id and never carries the conversation
   (session) id: in an `open` door that id is the conversation's only key, and
   an account is what people share.
5. **"In front of the model" is proven by the witness**, not by end-of-run
   state: the `context.injected` tool-result rows of the answering iteration's
   messages compose (`facts/inView.ts` · `witnessesOf`), and only EARLIER
   answers' results — distance ≥ 1, never a call of this run.
6. **Signals, not causes.** Three checks (decided-delivered, existence,
   empty-results); a check that could not run is listed as unreachable, and one
   that does not apply is left out of the count. A call the record shows
   PRESENTING an artifact (`artifacts.presented`) returned a receipt for the
   screen, not data: the empty-results check does not ask it.
7. **Judge everything; cap only what is listed.** The checks, the error and
   withheld counts read EVERY call and EVERY declared item
   (`facts/calls.ts` · `CallsRead.all`); the caps below bound only what is
   printed or listed, and every fold says "…and N more". A call no event names
   is counted as unread and kept — said to be unnamed, never dropped. A
   permission verdict refuses a call only when it is `deny` or `halt`
   (`gate_open` lets it run). A run id that owns no event of the record gets an
   account that says so, and claims nothing about that run.
8. **Bounded in serialized UTF-8 bytes.** The account is at most 128 KiB and
   the op's `{ account, shown }` body at most 192 KiB, including JSON escaping,
   punctuation and every repeated pointer (`size.ts`, `lib/boundedJson.ts`).
   The field caps keep ordinary accounts readable: 50 calls in the facts,
   five per row, shared item and long-text budgets, 12 pointers per sentence,
   50 per fact, 200 characters per fact name, and 2,000 per sentence variable.
   Pointer identities have a 200-byte JSON-content budget; their index/path
   still resolve the original leaf. When a complete account exceeds its
   byte budget, its listings are fitted fairly and each omitted line or fact
   is counted. Counts, checks and statuses still judge every item. If even
   the unlisted part exceeds the budget, the account says it cannot explain
   this record within the limit and counts it unread. On ANY saved record,
   a list is read to its cap and the rest counted. Tests include Unicode,
   JSON escapes and repeated pointers combined at the writer caps.
9. **Show me = allow-listed leaves** (`shown.ts` · `SHOW_ME_ALLOW_LIST`); the
   deny list (injection bodies, tool args and results, a decision's `why`,
   `resumeInput`, the live heap, history content) wins. An emptiness leaf is a
   derived `{ rows, at }`, never the rows — `at` is where the reader took the
   count (the fact's `countedAt`: the rowset, or the ticket's `rows`). The map's
   serialized-byte budget reserves the account and the body frame within
   192 KiB; one `#more` entry says further leaves are withheld.
10. **A tool's own words are printed as the tool wrote them** — `lookedFor`,
    `what`, `short`. An author who interpolates the caller's arguments into
    them puts those arguments in the report too (the af-1 "never interpolate"
    rule, `semantics/coverage/README.md`); the report is scoped to its owner.
    Under ANY redaction policy, those words are kept out of every event by
    the value-kind rule (`redaction/knownStrings.ts` · `keepKnownValues`),
    and the account counts the items it cannot print (law 11).
11. **A placeholder is never a value; KEPT OUT is never "not recorded".** A
    recording of a run under a redaction policy (an agent's `redact`) holds
    footprintjs's placeholder where the policy selected a value. The view reads
    a kept-out field or state key as ABSENT and NAMES it (`view.ts` ·
    `keptOut`, `RecordingView.isStateKeptOut`), and the readers that would
    otherwise claim an absence say it is kept out (`missing: 'redacted'`): the
    question (`asked.keptOut`), the answer — a run whose answer is kept out
    still finished — a tool result's emptiness (`unreachable.empty.redacted`),
    a call's outcome fields (the outcome reads `unknown`), the evidence gate's
    flagged values (`howSure.evidence.keptOut`), the history earlier results
    sit in (`unreachable.inView.redacted`, `beforePause.keptOut`), the state
    the standing rests on (`howSure.standing.keptOut`, from
    `AnswerAssessment.keptOut`), a declaration's words (`items.keptOut` — the
    items are counted and their kinds still judged,
    `signal.existenceNotChecked.keptOut`; `lookedFor` is left unsaid) and a
    typed answer's limits as data (`limitsData`, `missing: 'redacted'`). THE GUARD: the view notes every kept-out value
    a reader touches and every one it asks about; one touched and never asked
    about makes the whole account refuse to tell (`account.ts` ·
    `notToldAccount`, `scope.keptOut`) — never "no tool ran" read off a
    placeholder `toolCallId`.

    ```ts
    // a run under conversationRedaction() (test/redaction/agent-redaction.readers.test.ts)
    account.question; // { value: null, status: 'not-recorded', missing: 'redacted', … }
    account.rows[0].lines[0].text; // 'The question is kept out of this record.'
    ```

## Files

| file                         | job                                                                                                                                         |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `types.ts`                   | the `AnswerAccount` shape (one exported name; the family by indexed access)                                                                 |
| `view.ts`                    | `recordingView` — ONE indexed pass, filtered to this run                                                                                    |
| `facts/`                     | one reader per row: `asked`, `understood`, `calls` (+ `checked`), `found` (+ `inView`), `howSure`; `pausedLeg` — the part before a pause, from the state the record holds |
| `signals.ts`                 | the three checks, the signals, "Anything wrong", the one-liner                                                                              |
| `templates.ts` / `render.ts` | the closed table and its filler (grammar: `count` pairs, `allOf`, `joinAnd`, `distance`)                                                    |
| `account.ts`                 | `accountForAnswer`; the per-sentence catch (`unreadable.line@1`)                                                                            |
| `shown.ts`                   | `showLeaves` + the allow-list — the hosting op's half (af-3), not a door                                                                    |
| `pointerKey.ts`              | `answerAccountPointerKey` — the ONE key format of the `shown` map; a leaf, public so the lens looks pointers up by the key the server wrote |
| `declarations.ts`            | the app's declared data, validated (a caller error throws)                                                                                  |

## Changing the words

Change a template's text → bump its `version` AND
`ANSWER_ACCOUNT_TEMPLATE_SET_VERSION`, then regenerate the goldens
(`AF_ANSWER_ACCOUNT_GOLDEN=update npx vitest run test/answer-account`). The
pinned digest fails a word change without a bump. English-only surfaces for the
later locale map: the table itself, `joinAnd`'s ", " / " and ".

**A declared absence is what the tool REPORTED.** Every line the account says
about a call whose tool declared that nothing matched attributes it the way the
standing line does ("{who} reported no matching results"), with the scope the
tool declared kept: "It found" — `found.absent@2` ("… looked for {{lookedFor}}
and reported no matching results."), `found.bare@2` when no scope was declared,
and the same two before a pause (`found.beforePause.absent@2`,
`found.beforePause.bare@2`) — and "How sure" — `howSure.outcome.nothing@2`
("The call reported no matching results."). Template set 13. A declaration is
the tool's claim, vouched by the tool; whether the thing exists is not on the
record, and "found none" / "found nothing" read as if it were. A call that never
ran still "found nothing" (`found.refused` and its siblings): it read nothing.
Fixture A's rows, pinned in `turn2.A.txt`:

```text
  get_array_inventory looked for a VM disk in the RVTools export attributed to the array asked and reported no matching results.  ⟨found.absent@2 · tool:get_array_inventory · recorded⟩
  The call reported no matching results.  ⟨howSure.outcome.nothing@2 · tool:get_array_inventory · recorded⟩
```

**"It ran" only when the record shows it ran.** A call can end in an error
without its tool ever running: the model named a tool that does not exist, its
arguments failed the schema, a credential was blocked. The record says which on
`stream.tool_end.entered`, and `facts/calls.ts` · `outcomeOf` asks the one
reader of it (`semantics/toolRan.ts` · `toolRanOf`) once no rule or person
stopped the call. Template set 16:

| the record shows | `outcome` | It checked | It found |
|---|---|---|---|
| `error`, `entered: true` | `failed` | It ran {tool}, and the tool reported an error. (`checked.failed@1`) | {tool} returned an error, not a result. (`found.failed@1`) |
| `entered: false` | `not-executed` | It asked to run {tool}; the call was not executed. (`checked.notExecuted@1`) | {tool} did not run, so it found nothing. (`found.notExecuted@1`) |
| `error`, no `entered` | `ended-in-error` | It asked to run {tool}; the call ended in an error. (`checked.endedInError@1`) | The call to {tool} ended in an error, not a result. (`found.endedInError@1`) |

The third row is every error on a record written before `entered` existed:
there the field's absence proves nothing, so the words are true whether or not
the tool ran. "Nothing to report: none of the tool calls ran."
(`notChecked.noneRan@1`) is said only when every call is known not to have run
(refused, declined, not dispatched, not executed — `facts/checked.ts` ·
`knownNotRun`); otherwise, when no call returned a result, the line is "Nothing
to report: no tool call returned a result in this record."
(`notChecked.noResults@1`). The long-list line follows the same rule
(`notChecked.notListed@1` or `notChecked.notListed.noResults@1`).
The "Anything wrong" count gives a call that never reached its tool its own
count, "not executed" (`wrong.errors@2`), and never counts it as "failed":
"failed" is a tool that ran and ended in an error (`failed`) or an error on a
record that does not say (`ended-in-error`). `facts.errors` holds the same
tally (`failed`, the new `notExecuted`, …), read by both from one function,
`facts/errorCounts.ts` · `errorCounts`, so the data and the line cannot
disagree. The words live in `didItRunTemplates.ts`. Example, an unknown tool
name:

```text
  It asked to run reboot_host; the call was not executed.  ⟨checked.notExecuted@1 · library · recorded⟩
  Nothing to report: none of the tool calls ran.  ⟨notChecked.noneRan@1 · library · not-applicable⟩
  reboot_host did not run, so it found nothing.  ⟨found.notExecuted@1 · library · recorded⟩
  1 tool call did not run cleanly: 0 failed, 1 not executed, 0 refused by a rule, 0 declined by a person, 0 not run.  ⟨wrong.errors@2 · library · recorded⟩
```

A tool that ran can report `failure`, `denied`, `invalid`, `partial` or
`pending`. Its fact keeps `outcome: 'ran'` and carries `reportedStatus` from
the normalized `stream.tool_end.status`. The "It found" line names both facts.
A library refusal can also record `invalid`, so the line reports the recorded
status without attributing that word to the tool. Declared absence keeps its
coverage wording. The "Anything wrong" row consults the same completion rule
as committed history before saying no call failed or was refused. It also
counts every call with a reported result status, including calls omitted from
the displayed list. "How sure" points to the committed `reportedStatus` of
unfinished work and to the finding filed when the procedure advances past a
declared step. Rebuilding the appended line requires the recorded witnesses
and the complete display names it used.

When a saved bracket has a non-boolean `error`, `entered` or `notExecuted`,
`toolRanOf` returns `not-recorded` even beside a valid entry stamp. With a
recorded `error: true`, the account says the call ended in an error. Without
that error or a separate refusal, decline or settlement, it says how the call
ended is unknown. The account handles redaction placeholders first via
`keptOut`.

**Not covered yet.** The trace call journal and teaching commentary now read
execution evidence through `semantics/toolRan.ts`. Other readers still use
their own interpretation or project the bracket for downstream consumers.
The planned change "one answer to: did this call run" builds on this one:

- `adapters/observability/auditBounding.ts` · `createToolRunTracker`, and the
  OpenTelemetry adapter's `ranTools` (filled in `otel/events/dispatch.ts`,
  held in `otel/turns/state.ts`) and `otel/content/tools.ts` · `toolContent`:
  they treat a call as run when its
  bracket has no `error` and no `notExecuted`. A call declined on resume
  (a check-in or an ask) was never entered and carries no `error` (it reads
  `{ entered: false }`), so they count it as run, and the OpenTelemetry
  adapter exports its arguments and its "declined by human" text as tool
  content.
- `recorders/observability/StatusRecorder.ts` can say it got a result after a
  decline. `AgentThinkingTraceRecorder.ts` still classifies the structured
  beat as a return or error independently of the teaching sentence.
- `memory/causal/evidenceRecorder.ts` records call results and
  `recorders/observability/ToolLineageRecorder.ts` indexes returned values as
  tool provenance without consulting the entry stamp.
- `adapters/observability/xray.ts` sets the closing span status from the
  bracket. `LiveStateRecorder.ts`, `core/agent/componentObservers.ts` and
  `recorders/observability/status/statusTemplates.ts` use the bracket to
  close active calls or UI status.
- `recorders/observability/BoundaryRecorder.ts` copies `error` without
  `entered` into `tool.end`. `FlowchartRecorder.ts` uses the projected
  event to connect the result to the next model step. `bug-report/transcript.ts`
  also copies the error and omits the stamp. These projections cannot tell a
  tool that threw from a call that ended before entry.
- The trace toolpack's separate `inspect_tool_run` descent helper
  (`trace-toolpack/traceToolpack/innerRecords.ts`) can name a tool as having
  run from the call inventory alone.

Two other views use committed history instead of `tool_end`:

- The approver's trail, `core/checkin.ts` · `buildTrail`: each
  `CheckInTrail.toolCalls[].ok` is read from the history message's text, so an
  unknown tool name reaches the approver as `ok: true`. It is built from
  history, which does not carry `tool_end`; the per-call outcome on history
  comes with pull request 343 (`LLMMessage.outcome`), and is open until it
  merges. Only the summary sentence changed here ("1 tool call over 2
  iterations": calls, never runs).
- The account's rows before a pause (`facts/pausedLeg.ts`, read by
  `facts/checked.ts` · `checkedBeforePauseBlock`): they are read from committed
  history, which carries no `tool_end`, so an unknown tool name before a pause
  reads "the model read what came back from reboot_host; the tool did not say
  what it checked."
