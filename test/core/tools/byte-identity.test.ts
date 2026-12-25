/**
 * BYTE-IDENTITY — complete record and served-view fixture contracts.
 *
 * Occurrence addressing adds `callOccurrenceKey` to recorded calls and their witnesses,
 * and `callAddresses` to a saved argument pause. The guarded update command records
 * these additions in `reference/call-occurrence/additions.json`; each older capture
 * remains the exact reference for every other field. Only the four random batch
 * words are normalized, by order of appearance, keeping co-reference and slot.
 * The standing-evidence overlay adds 30 exact entry-ledger writes and their ordered
 * trace rows across 11 named cases, plus one returned-tool marker. Every served
 * view and all prior captures are unchanged.
 *
 * The served history writer adds one value-free row and a native set/append
 * trace entry at each proved call. Its own sidecar pins the exact ranges, verb
 * and placement. The prior record and occurrence sidecar remain byte-for-byte.
 * Use AF_TOOLS_REFERENCE=update-served-rows with explicit scenario names in
 * AF_TOOLS_REFERENCE_CASES to capture only this sidecar.
 * The source-link producer adds an exact consumer record at those same calls.
 * Its owner and occurrence positions are checked against the native history
 * before the historical comparisons, whose references stay unchanged.
 *
 * Migration14: native component ownership has a named expected record baseline
 * for28scenarios; three retain direct historical equality. Old JSON is preserved.
 * The explicit delta includes seed identity/transport/owner writes and matching
 * traces, plus observed completion-order permutations in existing parallel
 * slots. No actual record is sorted or filtered and the normalizer is unchanged.
 * The following notes describe earlier fixture migrations, not current proof
 * of whole-record equality with pre14 releases.
 *
 * DEFAULT ANSWER STANDING: each historical reference still holds with the
 * answer layer explicitly off at construction. Scenarios with an explicit
 * builder arm keep that arm. The same scenarios with unmodified construction
 * are checked against the full projection's SHA-256 when it changed, and
 * directly against the old reference when it did not. The manifest also
 * records the delivered answers that changed, including the resumed answer
 * whose text is absent from the parent projection.
 *
 * V15 ASSEMBLED COHORT: `agent-stepped-skill`, `agent-answer-layer` and
 * `agent-scoped-provider` now read reference/v15-assembled-cohort/. Those
 * captures keep the earlier step-completion and tool-outcome records plus
 * the native engine's normalized `beganAt` metadata. The assembled cohort's
 * manifest and fixture contract pin the three deltas; earlier captures remain.
 *
 * TOOL OUTCOME MARKER: a committed tool message whose call did not complete
 * now carries `outcome` (`semantics/toolOutcome.ts` · `callOutcomeOf`), the
 * fact the check-in trail reads first. The retained `agent-scoped-provider`
 * capture under reference/tool-outcome-marker/ adds one refused history entry field.
 * The earlier capture and its manifest remain under v14-native-components/.
 *
 * FINDINGS REFERENCE CONTEXT: five separately qualified ledger-enabled records
 * live under reference/findings-reference-context/ for the current-request
 * schema/instruction, late-v2 layout and advisory referenceStatus changes.
 * Their original migration records and manifest remain frozen. Pair comparison
 * classified all 290 leaf deltas per tree: 100 exact schema/instruction strings,
 * 20 DATA strings containing only the layout/status delta, five layout values,
 * five matching instruction-content hashes and 160 derived receipt measurements.
 * Content hashes and measurement deltas were independently recomputed. Every
 * prior stored JSON reference (all 60) remains byte-identical; no other value
 * or trace ordering changed. Projection, normalizer, guarded update and strict
 * equality assertions below are unchanged. Notice admission and historical
 * layout gaps have separate native positive and failing negative controls.
 *
 * SOURCE CONTRACT PROJECTION: only the two opted-in argument-source scenarios
 * route to reference/source-contract-projection/. Their prior current captures
 * and every historical manifest remain frozen. The new pair records required
 * source envelopes, accepted-origin teaching and the same native instruction's
 * current-cohort specialization, plus their derived hashes/measurements. No
 * scenario, record projection, normalizer or equality/update guard is changed.
 *
 * STEP OUTCOME: a procedure step whose tool declared no status now ends its
 * tool message with "Step 1 of 2 ran; its tool declared no status." instead
 * of "Step 1 of 2 done." (`routing/stepOutcome.ts` · `stepOutcomeOf`), and
 * the step nudge says the steps "had not been completed" (and asks for them
 * to be completed) where it said they "had not run". Only
 * `agent-stepped-skill` and `agent-answer-layer` have such a step. Their
 * earlier captures were generated with
 * AF_TOOLS_REFERENCE=update AF_TOOLS_REFERENCE_CASES=agent-stepped-skill,agent-answer-layer
 * and each diff is those two sentences plus the hashes and request sizes
 * computed from them.
 *
 * THINKING REPLAY: the `provider-defaults` reader gap's boundary sentence now
 * says that later preparation notes do not prove what was sent or accepted.
 * Exactly 79 `served[n].view.gaps[n].why` values across 30 references were
 * changed by literal replacement, not recapture. Structural comparison against
 * main verified every other value, including every commit log, is unchanged.
 * The assertions and volatile-field normalizer below remain unchanged.
 *
 * PHASE B LATE FINDINGS DATA: only the same five ledger-enabled references
 * are recaptured for the intentional schema/system/DATA/cache layout change.
 * The other 25 JSON references remain byte-identical, and the projection,
 * normalizer and strict equality law below are unchanged. A saved public
 * baseline record independently checks legacy replay without normalization.
 *
 * PHASE A FINDINGS ADMISSION: regenerated ONLY `agent-findings`, its judge,
 * window and contingent variants, and `agent-arguments-sources` (whose
 * scenario enables the ledger). The other 25 JSON references stayed byte-
 * identical; the separate normalizer control is the 26th unchanged test.
 * Full structural comparison found 217 indexed-path deltas, all from 20 new
 * `overwrite.findingsRequest` singleton witnesses, 15 new
 * `overwrite.findingsBatchRecordedAt` writes, and their exact `set` trace
 * rows shifting later indices. Removing only those added fields and rows
 * from a transient audit copy gives the entire prior document exactly,
 * preserving previous trace order. All served views, messages, system text,
 * schemas, cache markers and receipt values remain identical. The running
 * assertions retain every new fact; the normalizer is unchanged.
 *
 * 9.92.0 changed how a tool call is RESOLVED (dispatch follows the offer) and
 * what the tools slot REPORTS (`tools.shadowed` re-subjected, `tools.claim_swallowed`
 * added). Neither may touch a run in which every tool name has one claimant:
 * the commit log and the served view of every epoch must be the bytes they
 * were. The references under `./reference/` were generated on the 9.91.0 tree
 * BEFORE any source edit of that release (the shared-reference pair on a
 * 9.91.0 worktree, after the review that asked for it), by this same file in
 * update mode:
 *
 *   AF_TOOLS_REFERENCE=update npx vitest run test/core/tools/byte-identity.test.ts
 *
 * REGENERATED ON 9.93.0, and the whole delta against the 9.92.1 references is
 * on record here because a regeneration is a chance to lose the law: the
 * 9.92.1 references were re-run on the 9.92.1 tree first (16/16 green), the
 * two sets were diffed field by field, and EVERY moved path is one 9.93.0
 * moved on purpose — the receipt's new `cache.strategy` key (`'*'` on the
 * twelve agent fixtures, `null` on the two message-API ones; `llmcall`'s
 * receipt lives in its subflow log, outside this projection), the
 * `cache-transform` gap's `fields` growing by `cache.strategy`,
 * `tools.forced` and `tools.withheld` on every agent view, and that gap
 * LEAVING the three views whose receipt says no strategy ran
 * (`llmcall`, `message-api-chart`, `agent-message-api-chart-one-turn`).
 * No message, no tool, no other key moved on any fixture.
 *
 * ONE REFERENCE REGENERATED ON 9.94.3 (`agent-shared-tool-reference`), and
 * the delta is one path: `cacheMarkers` at the iteration-4 merge-back,
 * `[]` → the two markers the cache decision computed. The `[]` was a
 * PHANTOM: the parent writes `skillHistory` with `undefined` for "no skill
 * yet", footprintjs < 9.24.0 round-tripped that array through JSON on the
 * scope write (`undefined` → `null`), and `detectSkillChurn` counted the
 * `null` as a third skill and switched caching off. The gate ignores every
 * non-string slot now; the regenerated reference is green on BOTH the
 * lockfile's footprintjs 9.21.1 and 9.24.0 (verified), so what it pins is
 * the gate, not the substrate's byte shape.
 *
 * REGENERATED FOR REQUEST MEASUREMENT against commit 46ed56a: 14 of 15
 * fixtures gained 35 `receipt.requestMeasurement` values and four matching
 * `receipt\u001frequestMeasurement` set-trace rows in grouped commits. A
 * structural comparison against the committed originals found no other delta
 * after removing ONLY those additions from a transient audit copy. No message,
 * tool, cursor, gap or normalizer changed. The running comparison below keeps
 * all new values and traces, so later measurement drift still fails the test.
 *
 * ALL FIFTEEN REGENERATED ON 9.98.1, delta on record: the final branch's
 * MOUNT (`SUBFLOW_IDS.FINAL`) became a milestone, so its bundle on the parent
 * log gained `tags: ['milestone:decision', 'milestone-label:Answer']`. The
 * old and new sets were diffed line by line: on every fixture the only lines
 * that moved are tag lines (zero non-tag differences). No message, no tool,
 * no receipt key moved.
 *
 * 9.101.0: one new reference `agent-findings` (decorated
 * `dynamicToolSchemas[].inputSchema.properties._findings`, the `findingsLedger`
 * key, the `findings-ledger` system piece); none of the 15 moved. The 15 were
 * run on the 9.101.0 tree BEFORE the scenario existed (16/16 green, the
 * reference directory untouched by git), the one scenario was generated
 * alone (`-t agent-findings` under `AF_TOOLS_REFERENCE=update`, the 15 files
 * copied aside first and byte-compared after), and the new reference was
 * diffed path by path against its UNARMED twin — the same script with the
 * `_findings` keys removed, no `.findings()` — 104 moved paths, every one in
 * one of these families: the reserved property on every served schema
 * (`dynamicToolSchemas`, the served view's `tools.schemas`); the
 * `findingsLedger` key with its trace rows (`set` on the first write, the
 * engine's `append` encoding when a fresh array extends the previous one —
 * basis, then standing + basis, then the answer's standing; no conflict);
 * the `findings-ledger` piece everywhere a piece is recorded
 * (`activeInjections`, `activeByslot`, `systemPromptInjections`, the
 * receipt's `system.pieces` / `system.chars`, the served view's system text);
 * the EMISSION itself — the assistant turns' `toolCalls[].args` in `history`
 * / `llmLatestToolCalls` / the served `messages.asSent` carry `_findings`
 * verbatim, and the answer is raw in `call-llm`'s `llmLatestContent` and
 * peeled in the route's; and the receipt's `requestMeasurement` sizes, which
 * grow with the decorated tools slot, the piece and the args. No other key
 * moved. The scenario also pins the peel: its output-schema parser refuses
 * every key it does not know, so the run passes only because `_findings`
 * came off before the judge.
 *
 * `agent-findings` REGENERATED ALONE for step 3 (the answer turn served from
 * the ledger — `findings/serve.ts`, joined by `callLLM/prepareCall.ts · prepareCall`
 * and recomposed by `servedView · viewOf`); none of the 15 moved (run on the
 * step-3 tree first: 16/16 green, then the one scenario under
 * `AF_TOOLS_REFERENCE=update -t agent-findings` with the 15 copied aside and
 * `cmp`-equal after). The delta against the step-2 reference is 14 paths in
 * exactly three families: (1) the run constant `findingsServe:
 * 'ledger-and-facts'` on seed's commit (`commitLog[0].overwrite`) with its
 * one `set` trace row (the four "moved" trace paths after it are that row's
 * insertion shifting the rest); (2) the findings PIECE on the epoch-3 call —
 * the first call after a standing was declared — `receipt.system.pieces`
 * 3 → 4 (the new row `source: 'findings'`), `receipt.system.chars`/`hash`,
 * the served view's `system.text`, and the four `requestMeasurement` sizes
 * that grow with it; (3) nothing else: no `messages.entries`, no `asSent`,
 * no tool, no gap, no other key. NO ENTRY COLLAPSED in this reference,
 * because the scenario's only judged-noise standing (`c2`) is declared on
 * the ANSWER — after the last wire — and `c1` is a fact, served verbatim
 * under the default mode; the collapse is pinned by
 * `test/core/agent/findings-served.test.ts` and the receipt law for a
 * collapsed entry by `test/time-travel/receipt-conformance.test.ts`.
 *
 * `agent-findings` REGENERATED ALONE once more in step 3's second review
 * (the 15 copied aside and `cmp`-equal after): the piece's header lost its
 * per-iteration anchor ("composed for iteration N" → a constant — the piece
 * joins the ONE system block the cache marker covers, so an unchanged
 * ledger must serve unchanged bytes; `findings/serve.ts` · "The cache").
 * The moved set against the step-2 reference is the SAME 14 paths listed
 * above — only the values inside them moved: the header text at its two
 * sites (the epoch-3 receipt's findings piece and the served `system.text`),
 * that piece's `chars`/`hash`, `receipt.system.chars`/`hash`, and the four
 * `requestMeasurement` sizes. No new path.
 *
 * 9.102.0: one new reference `agent-findings-window` (the findings ledger
 * under `slidingWindow({ keepRecentTurns: 2 })` — eight calls, `c1` and `c3`
 * declared facts, `c2` noise, `c4` ruled-out); none of the 16 moved. The 16
 * were run on the step-4 tree first (16/16 green, the reference directory
 * untouched by git), then the one scenario was generated alone
 * (`-t agent-findings-window` under `AF_TOOLS_REFERENCE=update`, the 16
 * copied aside first and `cmp`-equal after). What the new reference holds —
 * read back from its bytes, not from the script: seven `compactions` records
 * on the compact stage's commits. Iteration 3 removes nothing and names no
 * pin (`c1` is inside the keep window, so the hold is free); iteration 4
 * names `'ledger-fact'` for `c1`'s turn and files `ledgerFacts { pinned:
 * [alpha_tool@1], yielded: 0, limit: 4 }`; iteration 5 drops `c2` and files
 * `droppedStandings: [{ c2, noise }]` beside `droppedObservations`;
 * iteration 6 holds `c1` and `c3` (two `'ledger-fact'` rows) and removes
 * nothing; iterations 7–9 drop `c4` (`ruled-out`), `c5` and `c6` (undeclared
 * — `standing` absent, never defaulted). No `standDown` anywhere (every
 * blocked boundary is followed by progress) and no `observations` block (the
 * recency pin's latest `alpha_tool` result is always inside the keep window
 * and spends no slot). The wire at the last epoch carries `user · c1 · c3 ·
 * c7 · c8`: both facts held past the keep window by the model's claim; the
 * noise and ruled-out results were collapsed to tickets on the epochs that
 * served them (two tickets in the served views) and then left. The
 * `'ledger-fact'` refusal, the `ledgerFacts` block and `droppedStandings`
 * are the ONLY record vocabulary this scenario adds over `agent-findings`;
 * the ledger rows, the piece and the decorated schemas are that scenario's
 * families.
 *
 * 9.102.0 (findings ledger packet 6 — the OFFER): the two ARMED references
 * `agent-findings` and `agent-findings-window` REGENERATED, each ALONE (the
 * other 17 files copied aside first and `cmp`-equal after each run; the 16
 * unarmed references pass untouched on the wired tree, 16/16 before the
 * regeneration). The delta against the 9.102.0 pair, path by path: (1) the
 * offer itself — `dynamicToolSchemas[].inputSchema.properties._findings
 * .properties.previous.items.properties.toolCallId` gains `enum: <the served
 * results with no standing yet, newest first>` and the "one of the ids
 * listed" description on EVERY epoch after the first (2 enum entries over
 * epochs 2–3 in `agent-findings`: `['c1']`, `['c2']`; 11 over epochs 2–9 in
 * the window scenario, each epoch listing exactly the undeclared ids the
 * window left on the wire), in the committed `dynamicToolSchemas` and the
 * served view's `tools.schemas` alike; (2) BECAUSE the offer moves per call,
 * the Tools mount's merge-back now WRITES `dynamicToolSchemas` on those
 * epochs — an `overwrite.dynamicToolSchemas` entry plus one `set` trace row
 * per epoch where 9.102.0 recorded an EMPTY commit (an unchanged decorated
 * list was a no-op merge-back); the seed's epoch-1 list is still the base
 * decoration and still the only write at epoch 1; (3) the findings-module
 * stage's shape: the `proposition` / `predicts` properties on every served
 * `_findings`, one clause on its top description, and the instruction's two
 * new lines at every site that records it (`activeInjections`,
 * `systemPromptInjections` with its `contentHash`, the served `system.text`
 * and `pieces[].text`); (4) the sizes that follow — `receipt.system.chars`
 * and the four `requestMeasurement` numbers on every call-llm commit. No
 * message, no ticket, no ledger row, no window record, no gap and no other
 * key moved on either reference.
 *
 * `agent-findings` and `agent-findings-window` REGENERATED ONCE MORE, each
 * ALONE, in packet 6's second review (the 15 other files copied aside and
 * `cmp`-equal after; the 16 unarmed references green before). The offer now
 * keeps a result the model can still read — a declared FACT or OPEN result
 * stays listed so a later call can revise it; only `noise` and `ruled-out`
 * leave (`findings/offer.ts · offeredResultIds`, `RETIRING_STANDINGS`) — and
 * the instruction's ninth line asks the model to name a result again only
 * to change its standing. The delta, path by path, in FIVE families and no
 * other: (1) the enum — `agent-findings` gains `c1` at epoch 3 (`['c2',
 * 'c1']`, the committed `dynamicToolSchemas` and the served view's
 * `tools.schemas` alike: 2 paths); the window scenario's enum keeps `c1`
 * from epoch 3 on and `c3` from epoch 5 on, so `['c2', 'c1']`, then
 * `['c3', 'c1']` after c2's noise, then `['c4', 'c3', 'c1']`, then
 * `['c5', 'c3', 'c1']` after c4's ruled-out, and so on while the window
 * holds both facts (24 paths); (2) the instruction's revised line at every
 * site that records it (`activeInjections`, `systemPromptInjections` with
 * its `contentHash`, the served `system.text` and `pieces[].text`); (3)
 * `receipt.system.chars` / `hash`; (4) the four `requestMeasurement` numbers
 * on every call-llm commit; (5) nothing else — 28 moved paths on
 * `agent-findings`, 104 on the window scenario, every one in families 1–4.
 * No message, no ticket, no ledger row, no window record and no gap moved:
 * the scenarios' models never named a fact twice, so the record's rows are
 * the rows they were.
 *
 * 9.104.0: one new reference `agent-findings-judge` (the `agent-findings`
 * script with a declared proposition on `c1` and a scripted classifier
 * judging both results — `.findings({ judge })`); none of the 17 moved (the
 * 17 run first on the 9.104.0 tree, copied aside, the one scenario generated
 * alone with `-t agent-findings-judge` under `AF_TOOLS_REFERENCE=update`,
 * `cmp`-equal after). Its delta against `agent-findings`, read by path: 46
 * added, 15 moved, 0 removed. Added: the two `JudgmentRow`s on
 * `findingsLedger` (kind · toolCallId · toolName · source · judge.name ·
 * judge.model · against · standing · the four `probabilities` · confidence ·
 * testsSubject · usage.inputTokens · usage.outputTokens · latencyMs ·
 * iteration — 17 paths each), and the `proposition` / `predicts` the script
 * declares, where the emission lives (`history`, `llmLatestToolCalls`, the
 * served `messages.asSent`) and on the basis row. Moved: the model's own
 * rows shift one index each behind the judgment filed before them, and the
 * commits that carry them. NOT added: a single path under `served.*` for
 * the judge — the piece, the collapse and the wire are `agent-findings`'
 * bytes, which is policy A on the record.
 *
 * 9.105.0: one new reference `agent-tool-choice` (`.toolChoice({ serve: {
 * top: 2 } })` over four tools and a skill; three narrowed calls, one miss);
 * none of the 18 moved (the 18 run first on the 9.105.0 tree — 19/19 green,
 * the reference directory untouched by git — copied aside, the one scenario
 * generated alone with `-t agent-tool-choice` under
 * `AF_TOOLS_REFERENCE=update`, `cmp`-equal after). What it holds, read from
 * its bytes: the `toolChoices` key with a `pick` and an `outcome` row per
 * call (`set` on the first write, the engine's `append` encoding after);
 * `dynamicToolSchemas` narrowed to two tools plus `read_skill` on calls 1, 2
 * and 4 and the full five on call 3 (`after-miss`); the served views'
 * `tools.schemas` and the receipts' `tools.schemaHashes` naming exactly those
 * lists; `toolsInjections` re-numbered to the served set; and the
 * `requestMeasurement` sizes that shrink with the tools slot. The miss on
 * call 2 (`lookup`, narrowed away) is answered off-wire — `history` holds
 * its result as it always would have.
 *
 * 9.106.0: one new reference `agent-ontology` (`.ontology(map)` over one
 * tool — two calls, the map's three nodes, two sources, one edge); none of
 * the 19 moved (the 19 run first on the wired 9.106.0 tree — 20/20 green,
 * the reference directory untouched by git — copied aside, the one scenario
 * generated alone with `-t agent-ontology` under `AF_TOOLS_REFERENCE=update`,
 * `cmp`-equal after). What it holds, read from its bytes: the run constant
 * `ontology` (`{ id, version, hash, spec }`, the whole spec) on seed's commit
 * with its one `set` trace row; the always-on `ontology` instruction
 * everywhere a piece is recorded (`activeInjections`, `activeBySlot`,
 * `systemPromptInjections`, the receipt's `system.pieces`); the ontology
 * PIECE — `source: 'ontology'`, last in the join — on every epoch's receipt
 * (`system.pieces`, `system.chars`/`hash`) and served view (`system.text`);
 * and the `requestMeasurement` sizes that grow with both. No message, no
 * tool, no gap, no other key.
 *
 * 9.110.0: one new reference `agent-findings-contingent` (`.findings()`
 * beside `.namesAndNumbersFromEvidence({ posture: 'assist' })` — the only
 * reference with BOTH doors — over a probe whose results carry DATA tokens:
 * call 2 rules `c1` out and passes `c1`'s value `fc1/7` as its own argument;
 * a JSON answer declares `c2` noise and quotes `c2`'s value `fc2/9`); none
 * of the 20 moved (the 20 run first on the wired 9.110.0 tree — 21/21 green,
 * the reference directory untouched by git — copied aside, the one scenario
 * generated alone with `-t agent-findings-contingent` under
 * `AF_TOOLS_REFERENCE=update` (1 passed, 21 skipped), `cmp`-equal after).
 * What it holds, read from its bytes: `findingsLedger` written three times
 * — `[basis:c1]`, then `[standing:c1 ruled-out, basis:c2, contingent
 * { declaredOn: { toolCallId: 'c2' }, value: 'fc1/7', carriers: [{ c1,
 * ruled-out }] }]` (the dispatch moment, after the basis row and before
 * `tool_start`), then `[standing:c2 noise, contingent { declaredOn:
 * 'answer', value: 'fc2/9', carriers: [{ c2, noise }] }]` on the route's
 * commit (the answer moment, after the gate's verdict); the served piece on
 * epoch 3 carrying `contingent (read off the record):\ntool:c2 used fc1/7
 * from tool:c1 (ruled-out)` between the `limitations` bucket and the
 * `undeclared:` line;
 * the instruction's eleventh line (`FINDINGS_CONTINGENT_LINE`) at every
 * site a piece is recorded, on every epoch — and on NO `.findings()`-only
 * reference (`agent-findings`, `-window`, `-judge` carry ten lines still);
 * no `unsupportedValues` (every value the answer states was read from a
 * result) and no `totalCacheReadTokens` (the mock reports no cache reads —
 * the key is value-conditional and absent here by law).
 *
 * Honesty step 3 (the inputs layer, `assume` only): two new references,
 * `agent-arguments-assume` and `agent-arguments-assume-limits` (the second
 * beside `.limitsTravelWithTheAnswer()`, which none of the other 21 arms);
 * none of the 21 moved (the 21 run first on the wired tree — 21/21 green, the
 * reference directory untouched by git — copied aside, the two generated
 * alone with `-t agent-arguments-assume` under `AF_TOOLS_REFERENCE=update`,
 * the 21 `cmp`-equal after). What they hold, read from their bytes: the run
 * constant `honestyLayers: { inputs: true }` on seed's commit; the served
 * `search_logs` schema with `window` out of `required` and the rule's
 * sentence on its description, at seed and on every epoch; the `sf-inputs`
 * mount on the parent log with its `milestone:decision` / `Inputs` tags on
 * every iteration, its output mapping writing `findingsLedger` (ONE
 * `argument` row, `source: 'default'`, `turn: 1`, `period: true`) and
 * `argumentResolutions` (one fill, stamped with iteration 1) once, on the
 * iteration that dispatched, and nothing on the answer's iteration; the tool
 * message's `toolChars` in `history` beside the note appended after the
 * tool's own bytes, and the note in the served view of epoch 2 (the
 * boundary field stripped from the wire). The `-limits` twin is byte-EQUAL to
 * its sibling in this projection, which is the point it pins: arming the
 * limits block beside the layer moves nothing on the parent log or the wire.
 * The block itself is composed inside the Final subflow, whose own log this
 * projection does not read; `test/core/agent/arguments/layer.test.ts` pins
 * the answer's bytes.
 *
 * Honesty step 4 (the batch ask): two new references, `agent-arguments-ask`
 * (the leg that paused on the library's ask) and `agent-arguments-ask-resumed`
 * (the leg the person's answer resumes, on a fresh executor from the stored
 * checkpoint); none of the 23 earlier ones moved (run first on the wired tree
 * — 23/23 green — copied aside, the two generated alone with
 * `-t agent-arguments-ask` under `AF_TOOLS_REFERENCE=update`, the 23
 * `cmp`-equal after). `requestId` joined the volatile keys — a typed ask's
 * stamp carries the agent's run id, a clock — and no earlier reference holds
 * the key. What they hold, read from their bytes: on the paused leg, the
 * `sf-inputs` mount's output mapping writes `findingsLedger` (ONE `argument`
 * row, `rule: 'ask'`, `asked: 'missing'`, no value) and `argumentResolutions`
 * (the call's entry names `ask: ['window']`, no fill), and ToolCalls commits
 * `argumentAsk` — the batch ask's working state with its question out — and
 * NOTHING else: no assistant turn in `history`, no `pausedToolCallId`, no
 * dispatch. On the resumed leg, ToolCalls' re-run is the first bundle: the
 * `answered` row appended to the ledger, `argumentAsk` set to nothing (the ask
 * settled), and the batch dispatched on its ordinary path — the tool message
 * carries the answered note after the tool's own bytes and `toolChars`.
 *
 * Honesty step 5 (declared sources): one new reference, `agent-arguments-sources`
 * (`.findings({ argumentSources: true })` beside a tool whose `ask` rule carries a
 * declared phrase; the model's call declares `_findings.from` with a quote of the
 * person's words); none of the 25 earlier ones moved (copied aside, the new one
 * generated alone with `-t agent-arguments-sources` under
 * `AF_TOOLS_REFERENCE=update`, the 25 `cmp`-equal after). What it holds, read
 * from its bytes: the run constant `honestyLayers: { argumentSources: true,
 * inputs: true }` on seed's commit; the served `search_logs` schema whose
 * `_findings` carries `from` (at seed and on both epochs; no other tool is
 * served here), and the findings instruction with its sources line in every
 * recorded piece; the `sf-inputs` mount's output mapping writing ONE `argument`
 * row — `source: 'said'`, `claimed: 'user'`, `matched: 'phrase'`, the quote in
 * the tool's own view — and NO `argumentResolutions` (the call runs as sent:
 * nothing to fill, nothing to ask); no `userMessageFrom` (a person's message).
 *
 * Step 5, round 1 of the paid bench's fixes: `agent-arguments-sources` MOVED,
 * on purpose and only in what is served — `from`'s descriptions (no
 * "Optional", what the record keeps, the sources named once), `from` in the
 * ruled tool's `_findings.required`, the `ask` sentence naming
 * `_findings.from`, and the findings instruction WITHOUT its sources line
 * (the receipt's pieces and sizes follow); every row, key and verb is as it
 * was. One new reference, `agent-arguments-sources-only`
 * (`.inputsLayer({ argumentSources: true })`, no `.findings()`): the ruled
 * tool's `_findings` carries `from` alone, the system prompt is the app's
 * `bot` alone, no `findingsServe` constant, the ONE `argument` row
 * (`said`, `matched: 'phrase'`) and no basis row. The other 25 did not move
 * (run on the fixed tree before regenerating: 25/25 green, the 21 unarmed ones
 * and steps 3–4's four among them; the two generated alone with
 * `-t agent-arguments-sources` under `AF_TOOLS_REFERENCE=update`).
 *
 * Honesty step 7b (the results layer): the FOUR inputs-layer references
 * REGENERATED — `agent-arguments-assume`, `-assume-limits`, `-ask` and
 * `-ask-resumed` — because their `search_logs` declares a `ToolPeriod`
 * (`period: { argument: 'window' }`), which is step 7b's arm: a tool that
 * declares a period argument owes a period on its results, and one that says
 * nothing is recorded as silence. None of the other 21 moved (run first on the
 * wired tree, the four regenerated alone with `-t agent-arguments` under
 * `AF_TOOLS_REFERENCE=update`, the 21 `cmp`-equal after). The delta was read
 * bundle by bundle with the new `sf-results` bundles set aside and execution
 * indices normalized, and it is EXACTLY three families on each: (1) seed's
 * run constant `honestyLayers` gains `results: true` (the two legs that run
 * seed); (2) the `sf-results` mount at the loop head — two bundles per visit
 * (the mount and its output mapping), a visit on iteration 1 that reads no
 * batch and writes nothing, and, on every leg that dispatched the batch, a
 * visit after ToolCalls whose output mapping appends ONE `period` row to
 * `findingsLedger` (`{ kind: 'period', turn: 1, toolCallId: 'c1', toolName:
 * 'search_logs', iteration: 1, verdict: 'undeclared', argument: 'window' }` —
 * the mock's result declares no period); on the resumed leg that visit is the
 * loop landing on the new target after the resumed batch, which is the proof
 * that a resume reaches it; (3) every later bundle's `idx` shifts by the
 * inserted bundles. No served view moved — the layer serves the model nothing —
 * and no message, tool, receipt or other key moved.
 *
 * …and one new reference, `agent-results-period` (`.resultsLayer()` over a tool
 * whose RESULTS declare their period and that declares no `ToolPeriod`): the
 * run constant `honestyLayers: { results: true }`; `coverageDeclared` rows that
 * carry the declared period in camelCase (a described result with a period and
 * no coverage lists files a `'ledger'` row with three empty lists; the
 * absence's row carries `readAt`, which the normaliser reads as a clock); the
 * `sf-results` visits, each batch's appending one `period` row (`covered` for
 * `host-103`, `not-held` for `host-999`); and the served tool messages carrying
 * each `period` as the tool declared it, snake_case (`read_at`).
 *
 * Step 7b's first review round REGENERATED four of those five —
 * `agent-arguments-assume`, `-assume-limits`, `-ask-resumed` and
 * `agent-results-period` — when the layer stopped telling a batch from a
 * re-entry by call id (a provider may reuse one; a resumed leg repeats the ids
 * of the leg that failed) and started reading the iteration that dispatched
 * the batch, which ToolCalls now stamps beside it under the arm. The four were
 * copied aside, regenerated alone under `AF_TOOLS_REFERENCE=update -t …`, the
 * other 22 `cmp`-equal after, and each diffed path by path: the delta is ONE
 * family — every `tool-calls` bundle that dispatched a batch gains
 * `toolResultsIteration` (the batch's iteration: 1, and 2 for the second batch
 * of `agent-results-period`) in `overwrite`, with one `set` trace row that
 * shifts the bundle's other trace rows by one. `agent-arguments-ask` did not
 * move: its leg pauses on the ask before dispatch starts, so nothing is
 * stamped. No served view, message, row or other key moved.
 *
 * Step 7b's bench round 1 REGENERATED `agent-results-period` alone (copied
 * aside, `AF_TOOLS_REFERENCE=update -t agent-results-period`, the other 26
 * untouched): the serve door now adds the verdict word and its one clause to a
 * period the store did not hold all of (`coverage/read.ts` · `withPeriodServed`).
 * The delta is ONE family — the served `host-999` absence (`not-held`) gains
 * `"verdict":"not-held"` inside its period and reads `ABSENCE_NOTE_HELD_ONLY`
 * plus the `not-held` clause, in every place that served string is recorded
 * (the tool message, `lastToolResult`, `toolResults`, the injection's raw
 * content and hash, the sent view) and the request measurement that counts
 * it. The `covered` `host-103` result, every row and every other key did not
 * move.
 *
 * Honesty step 6 (the answer layer): one new reference, `agent-answer-layer`
 * — the `agent-stepped-skill` scenario with `.answerLayer()` on, so the delta
 * is read against its unarmed twin line by line; none of the 25 earlier ones
 * moved (run first on the wired tree — 25/25 green — copied aside, the one
 * generated alone with `-t agent-answer-layer` under
 * `AF_TOOLS_REFERENCE=update`, the 25 `cmp`-equal after). What it holds, read
 * from its bytes against the twin: the run constant `honestyLayers: { answer:
 * true }` on seed's commit, and — on the Route commit of the answer the step
 * judge ACCEPTED (the one nudge already spent) — the `findingsLedger` key
 * with ONE `steps-unfinished` witness row (`turn: 1`, the unrun step's
 * position and tool, never its note). Nothing else on the parent log moves:
 * the layer's stage runs inside the Final subflow, whose own log this
 * projection does not read, and the final mount's output mapping is the
 * bytes it always was (it receives the answer string). The event and the
 * `turn_end` field are pinned by `test/core/agent/assessment/answer-layer.test.ts`.
 *
 * The merge of step 5 (declared sources) with steps 6 and 7b REGENERATED step
 * 5's two references, `agent-arguments-sources` and `-sources-only`, alone
 * (copied aside, `AF_TOOLS_REFERENCE=update -t agent-arguments-sources`; the
 * other 28 green untouched): their `search_logs` declares a `ToolPeriod`
 * (`period: { argument: 'window', spelling: 'lookback' }`), which is step 7b's
 * arm. Read bundle by bundle with the `sf-results` bundles set aside and
 * execution indices normalized, the delta is EXACTLY step 7b's families: seed's
 * `honestyLayers` gains `results: true` (beside `inputs` and `argumentSources`);
 * the `sf-results` visits at the loop head (iteration 1 writes nothing; the
 * visit after ToolCalls appends ONE `period` row for `c1`, `argument: 'window'`);
 * the dispatching `tool-calls` bundle gains `toolResultsIteration: 1` with one
 * `set` trace row; and every later index shifts (the served views'
 * `callRuntimeStageId` among them). The `argument` rows, the served schemas,
 * messages and every other key did not move.
 *
 * The time layer's step T3 (the run clock): one new reference,
 * `agent-time-clock` — `periodDeclaringBackupRuns` under `.time({ zone:
 * 'America/Los_Angeles' })` and `.limitsTravelWithTheAnswer()`, run with
 * `time: { now }`. None of the earlier references moved (the arm is off in
 * each: no row, no read, no changed line). What it holds: seed's commit gains
 * the `findingsLedger` key with ONE `clock` row (`nowSource: 'app'`,
 * `zoneSource: 'builder'`, `turn: 1`); each dispatching `tool-calls` bundle
 * appends one `call` row (`dispatchedAt` normalised as a clock by its key);
 * the served views are the unarmed twin's (the layer serves the model
 * nothing); and the final answer's `Period:` lines render in Los Angeles time
 * with the zone named.
 *
 * Code in an answer (the script record): one new reference,
 * `agent-script-artifact` — `codeRunnerTool` (which now declares `script`)
 * under `.namesAndNumbersFromEvidence({ code: 'match' })` and
 * `.scriptTravelsWithTheAnswer()`, the answer showing the submitted program
 * byte for byte. None of the earlier references moved: no earlier scenario
 * arms either, so no `script` row is filed, no new key is read and no line
 * changes. What it holds: the dispatching `tool-calls` bundle appends ONE
 * `script` row (`text` the program submitted, `outcome: 'completed'`,
 * `exitCode: 0`, `turn: 1`); the served view of the code tool's schema is the
 * unarmed tool's (the declaration rides the Tool, never the wire); the Route
 * decider reads `findingsLedger` and `turnNumber` for the match; and the
 * matched block files no value candidate. The attachment rides the Final
 * subflow, whose own log this projection does not read; its bytes are pinned
 * by `test/core/agent/evidence/script-artifact.test.ts`.
 *
 * The time follow-ups G15/G16 (the run clock served): `agent-time-clock` ONLY
 * was regenerated (`-t agent-time-clock` under `AF_TOOLS_REFERENCE=update`);
 * every unarmed reference is untouched. The delta, path by path: the Tools
 * slot's commit gains `timeLine` (`{ iteration: 1, text }` — the one line's
 * opening and "This turn's time: Saturday 2026-09-26 03:05
 * America/Los_Angeles (UTC-07:00).") and each later composition re-stamps
 * `timeLine.iteration`; each served view gains ONE `requestOnly` entry
 * (`reason: 'time-window-line'`), its `messages.count` +1 and the measured
 * message bytes +295. Nothing else moved — the history, the tools, the
 * system prompt and the answer's `Period:` lines are the 9.134.0 bytes.
 *
 * ALL THIRTY REGENERATED ON footprintjs 9.41.0. The old and new sets were diffed structurally, leaf by leaf:
 * every moved leaf is one of `runtimeStageId` / `stage` / `stageId` / `tags`
 * / `phase` — zero others, so no value, verb, message, tool or receipt key
 * moved. Two engine changes account for all of it: R13 (9.34.0) records a
 * mount's outputMapper merge-back under the MOUNT, so 247 merge-back bundles
 * changed their three ids and the mount's declared milestone tags moved with
 * them (247 removed from the previous stage's bundle, 247 added to the
 * merge-back); and 9.39.0 stamps `phase` on a stage's continuation bundles
 * (419 `'exit'` on mount exits, 221 `'repeat'` on fork fan-out settles).
 *
 * Owned tool-schema closure (N3, baseline 7398d84d): the ten references that
 * serve `read_skill` REGENERATED ALONE under `AF_TOOLS_REFERENCE=update -t ...`,
 * after all 31 tests passed on an independent baseline snapshot and all 30
 * original files were copied aside. The recursive audit found exactly 185
 * moved paths: 57 additions of `inputSchema.additionalProperties: false` on
 * `read_skill`, and 128 measurement leaves — `requestMeasurement.slots.tools`
 * and `.total`, both `jsonBytes` and `jsonChars`, each +29 on 32 requests.
 * Each tools size equals the corresponding served schemas' serialized size;
 * the added member is exactly 29 bytes/chars. The other 20 references remain
 * byte-identical. No message, body, enum, trace, normalizer or other key moved.
 *
 * Prompt caching chosen by CAPABILITY, with a moving breakpoint: 27 of the
 * thirty REGENERATED, diffed structurally leaf by leaf against HEAD. The
 * whole delta is two keys. (1) `receipt.cache.strategy`, 74 leaves: `'*'` →
 * `'none'` — the strategy is named by the capability it serves now, and a
 * `mock()` provider declares no prompt caching. (2) `cacheMarkers`, written in
 * the commit log (27 overwrite + 27 trace leaves, 21 array members): the
 * conversation-tail marker (`field: 'messages'`, the last history index)
 * beside the system/tools ones, so the list now changes every iteration and
 * is written where an unchanged list used to commit nothing. `servedAt` did
 * not move on any fixture, and no message, tool, system piece or other key
 * moved anywhere — the model is served the same bytes; only the markers that
 * say what may be cached are new.
 *
 * Every scenario is a real run — the receipt-conformance shapes, each in the
 * configuration that has no name collision — and what is compared is the
 * whole `commitLog` plus `servedAt(k)` for every located epoch, after ONE
 * normalisation: the values that differ between two runs of the same
 * configuration (run ids, salted digests, clocks) are replaced by a marker.
 * The Messages record migration is reversed only for its own writes so the
 * historical files and hashes stay pinned. The native append law is checked
 * separately by message-injection-growth.test.ts. Every other recorded key,
 * list order and write verb still compares here by name.
 *
 * THE CACHE DECISION'S TWO CORRECTIONS, as an overlay, not a regeneration:
 * the references above stay byte-for-byte (their manifests pin them), and
 * `reference/cache-decision/cache-decision-edits.json` holds, per case, the
 * whole-value edits that turn each into today's record
 * (`cache-decision-reference.ts`). The `tools` breakpoint is now the last
 * tool of the served list's stable prefix, not an injection count read as a
 * wire index, so a tools marker moves or appears inside 59 existing
 * `cacheMarkers` values across 25 cases; the ontology instruction became
 * cacheable by default, so in `agent-ontology` alone its injection's `cache`
 * reads `'always'`, the system marker reaches it, the conversation marker is
 * placed, and one merge-back that wrote no markers writes them (with its
 * `cacheMarkers` trace row). Generated by this file under
 * `AF_TOOLS_REFERENCE=update-cache-decision` with the 25 names in
 * `AF_TOOLS_REFERENCE_CASES`; that mode refuses any difference outside those
 * three families, and applying an edit checks its `before` value. The older
 * default-standing fingerprints are checked with the edits reversed.
 *
 * Deliberately NOT here: a multi-turn `buildAgentMessageApiChart` run. Its
 * tools slot accumulated across turns until 9.92.0 (`['weather','weather']` on
 * turn 2) and the fix changes those bytes on purpose; the single-turn shape of
 * the same chart IS here, because turn 1 was never affected.
 *
 * Test types (Convention 3): regression (every scenario) / integration (every
 * run is real) / documentation (the reference files are a readable record of
 * what a run commits).
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { legacyMessageInjectionLog } from '../../helpers/legacyMessageInjectionLog.js';
import { normalizeCallOccurrences } from '../../helpers/normalizeCallOccurrences.js';
import { removeVerifiedSourceLinkConsumers } from './source-link-consumer-reference.js';
import {
  occurrenceAdditions,
  occurrenceReferenceText,
  withOccurrenceAdditions,
  type OccurrenceAddition,
} from '../../helpers/occurrenceReference.js';
import {
  servedRowAdditions,
  servedRowReferenceText,
  withServedRowAdditions,
  withoutServedRows,
  type ServedRowAddition,
} from './served-row-reference.js';
import {
  assertNativeReadWindowMetadata,
  type NativeWindowAddition,
} from './native-cohort-metadata.js';
import {
  cacheDecisionEditsBetween,
  cacheDecisionReferenceText,
  withCacheDecisionEdits,
  withoutCacheDecisionEdits,
  type CacheDecisionEdit,
} from './cache-decision-reference.js';
import {
  standingEvidenceCases,
  withStandingEvidence,
  withoutExecutionReceipt,
} from './standing-evidence-reference.js';
import { flowChart, FlowChartExecutor, type FlowChart } from 'footprintjs';
import {
  codeRunnerTool,
  absent,
  Agent,
  defineTool,
  describedResult,
  epochLocations,
  isInputPause,
  LLMCall,
  servedAt,
  slidingWindow,
  type AgentRunResult,
} from '../../../src/index.js';
import { buildMessageApiChart } from '../../../src/core/agent/buildMessageApiChart.js';
import { buildAgentMessageApiChart } from '../../../src/core/agent/buildAgentMessageApiChart.js';
import { defineSkill, skillGraph } from '../../../src/injection-engine.js';
import { skillScopedTools, staticTools } from '../../../src/tool-providers/index.js';
import { mockClassifier, type ClassifyResult } from '../../../src/classify/index.js';
import { defineOntology } from '../../../src/ontology/index.js';
import type {
  LLMMessage,
  LLMRequest,
  LLMResponse,
  LLMToolSchema,
} from '../../../src/provider-contract/types.js';

// ─── the harness ─────────────────────────────────────────────────────

type Reply = { content: string; toolCalls?: { id: string; name: string; args: object }[] };
type Snapshot = NonNullable<ReturnType<Agent['getSnapshot']>>;
type CreateAgent = typeof Agent.create;
type Capture = { readonly snapshot: Snapshot; readonly answer?: string };

const createWithStandingOff: CreateAgent = (options) =>
  Agent.create({ ...options, answerLayer: false });

function capture(snapshot: Snapshot, result?: unknown): Capture {
  return { snapshot, ...(typeof result === 'string' && { answer: result }) };
}

function scripted(script: readonly Reply[]) {
  let i = 0;
  return {
    name: 'byte-identity-mock',
    carriesForcedToolChoice: true,
    complete: async (_req: LLMRequest): Promise<LLMResponse> => {
      const reply = script[Math.min(i, script.length - 1)] ?? { content: 'done' };
      i += 1;
      return {
        content: reply.content,
        toolCalls: reply.toolCalls ?? [],
        usage: { input: 0, output: 0 },
      };
    },
  };
}

const answer = (content: string): Reply => ({ content });
/** A classifier answer ranking `names` highest first — the tool-choice question's shape. */
const rank = (...names: string[]): ClassifyResult => ({
  model: 'jev-1.13.0',
  answers: {
    tool: {
      type: 'choice',
      choice: names[0]!,
      confidence: 0.8,
      probabilities: Object.fromEntries(names.map((n, i) => [n, 0.9 - i * 0.2])),
    },
  },
  usage: { inputTokens: 100, outputTokens: 8 },
  latencyMs: 5,
});
const call = (id: string, name: string, args: object = {}): Reply => ({
  content: '',
  toolCalls: [{ id, name, args }],
});
const tool = (name: string) =>
  defineTool({ name, description: `the ${name} tool`, execute: () => `${name} result` });

const TOOL_THEN_DONE = [call('c1', 'alpha_tool'), answer('done')];

/** A log search whose look-back period is RULED (the inputs layer): `assume: '2h'`. */
const ruledSearchLogs = () =>
  defineTool({
    name: 'search_logs',
    description: 'Error lines for one service over a look-back period.',
    inputSchema: {
      type: 'object',
      required: ['service', 'window'],
      properties: {
        service: { type: 'string', description: 'Service name.' },
        window: { type: 'string', enum: ['1h', '2h', '24h'], description: 'Look-back period.' },
      },
    },
    askOrAssume: { window: { assume: '2h' } },
    period: { argument: 'window', spelling: 'lookback' },
    execute: (args: Record<string, unknown>) => ({ service: args.service, errors: 0 }),
  });
const RULED_THEN_DONE = [call('c1', 'search_logs', { service: 'checkout' }), answer('No errors.')];

/** The same search whose period the PERSON is asked for (step 4): `ask`, with choices. */
const askingSearchLogs = () =>
  defineTool({
    name: 'search_logs',
    description: 'Error lines for one service over a look-back period.',
    inputSchema: {
      type: 'object',
      required: ['service', 'window'],
      properties: {
        service: { type: 'string', description: 'Service name.' },
        window: { type: 'string', enum: ['1h', '2h', '24h'], description: 'Look-back period.' },
      },
    },
    askOrAssume: {
      window: { ask: 'Which period should the search cover?', choices: ['1h', '24h'] },
    },
    period: { argument: 'window', spelling: 'lookback' },
    execute: (args: Record<string, unknown>) => ({ service: args.service, errors: 0 }),
  });

/**
 * The same search under DECLARED SOURCES (step 5): its period is asked of the
 * person, one choice carries a phrase the author vouches for, and the model
 * declares where its value came from (`_findings.from`, a quote of the
 * person's words) — the phrase checks the quote out, and the call runs.
 */
const sourcedSearchLogs = () =>
  defineTool({
    name: 'search_logs',
    description: 'Error lines for one service over a look-back period.',
    inputSchema: {
      type: 'object',
      required: ['service', 'window'],
      properties: {
        service: { type: 'string', description: 'Service name.' },
        window: { type: 'string', enum: ['1h', '2h', '24h'], description: 'Look-back period.' },
      },
    },
    askOrAssume: {
      window: {
        ask: 'Which period should the search cover?',
        choices: [{ value: '24h', said: ['past day'] }, '1h'],
      },
    },
    period: { argument: 'window', spelling: 'lookback' },
    execute: (args: Record<string, unknown>) => ({ service: args.service, errors: 0 }),
  });
const SOURCED_THEN_DONE = [
  call('c1', 'search_logs', {
    service: 'checkout',
    window: '24h',
    _findings: {
      basis: 'direct',
      from: [{ argument: 'window', source: 'user', quote: 'the past day' }],
    },
  }),
  answer('No errors.'),
];

/** …and without the findings ledger: `_findings` carries `from` alone, so the call declares no basis. */
const SOURCED_ONLY_THEN_DONE = [
  call('c1', 'search_logs', {
    service: 'checkout',
    window: '24h',
    _findings: { from: [{ argument: 'window', source: 'user', quote: 'the past day' }] },
  }),
  answer('No errors.'),
];

/**
 * The declared-sources run: the person's message carries the words the model
 * quotes — beside the findings ledger (`.findings({ argumentSources: true })`),
 * or without it (`.inputsLayer({ argumentSources: true })`, `ledger: false`).
 */
async function sourcesRun(createAgent: CreateAgent, ledger = true): Promise<Capture> {
  const builder = createAgent({
    provider: scripted(ledger ? SOURCED_THEN_DONE : SOURCED_ONLY_THEN_DONE) as never,
    model: 'mock',
    maxIterations: 6,
    reactMode: 'dynamic',
  })
    .system('bot')
    .tool(sourcedSearchLogs());
  const agent = (
    ledger
      ? builder.findings({ argumentSources: true })
      : builder.inputsLayer({ argumentSources: true })
  ).build();
  const result = await agent.run({ message: 'any errors on checkout in the past day?' });
  return capture(agent.getSnapshot()!, result);
}

/**
 * A backup search whose RESULTS declare the period their read covered (honesty
 * step 7b) — no `ToolPeriod`, so the results layer is armed by `.resultsLayer()`.
 * `host-103` finds rows inside what the export holds (`covered`); `host-999`
 * finds nothing, asked about an hour after the export ends (`not-held`).
 */
const periodDeclaringBackupRuns = () =>
  defineTool({
    name: 'backup_runs',
    description: 'Failed backup runs for one host, read from the nightly backup export.',
    inputSchema: {
      type: 'object',
      required: ['host'],
      properties: { host: { type: 'string', description: 'Host name.' } },
    },
    execute: (args: Record<string, unknown>) => {
      const host = String(args.host);
      const provenance = { measuredAt: '2026-09-26T02:00:00Z', source: 'nightly backup export' };
      const held = { from: '2026-08-27T02:00:00Z', to: '2026-09-26T02:00:00Z' };
      return host === 'host-103'
        ? describedResult({
            facts: [{ entity: host, failed: 2 }],
            provenance,
            period: { queried: { from: '2026-09-25T00:00:00Z', to: '2026-09-26T00:00:00Z' }, held },
          })
        : absent({
            what: `failed backup runs for ${host}`,
            checked: ['every job in the 02:00 export'],
            provenance,
            period: {
              queried: { from: '2026-09-26T09:00:00Z', to: '2026-09-26T10:00:00Z' },
              held,
              readAt: '2026-09-26T10:00:03Z',
            },
          });
    },
  });
const PERIOD_THEN_DONE = [
  call('c1', 'backup_runs', { host: 'host-103' }),
  call('c2', 'backup_runs', { host: 'host-999' }),
  answer('Two failures on host-103; none found for host-999.'),
];

/** The paused leg of an ask run, or — `resumed` — the leg the answer resumes (a fresh executor). */
async function askRun(createAgent: CreateAgent, resumed: boolean): Promise<Capture> {
  const agent = createAgent({
    provider: scripted(RULED_THEN_DONE) as never,
    model: 'mock',
    maxIterations: 6,
    reactMode: 'dynamic',
  })
    .system('bot')
    .tool(askingSearchLogs())
    .build();
  const paused = await agent.run({ message: 'go' });
  if (!resumed) return capture(agent.getSnapshot()!, paused);
  if (!isInputPause(paused)) throw new Error('askRun: expected the library’s ask');
  const result = await agent.resume(JSON.parse(JSON.stringify(paused.checkpoint)), {
    requestId: paused.awaitingInput.requestId,
    values: { f1: '24h' },
  });
  return capture(agent.getSnapshot()!, result);
}

const graphOf = () =>
  skillGraph({
    skills: [
      defineSkill({
        id: 'alpha',
        description: 'alpha does things',
        body: 'ALPHA_BODY',
        tools: [tool('alpha_tool')],
      } as never),
      defineSkill({
        id: 'beta',
        description: 'beta does things',
        body: 'BETA_BODY',
        tools: [tool('beta_tool')],
      } as never),
    ],
    start: 'alpha',
    steps: [{ from: 'alpha', to: 'beta', onToolReturn: 'alpha_tool' }],
    check: 'off',
  });

type Build = (a: ReturnType<typeof Agent.create>) => ReturnType<typeof Agent.create>;

async function agentRun(
  createAgent: CreateAgent,
  reactMode: 'dynamic' | 'dynamic-grouped',
  script: readonly Reply[],
  build: Build,
  options: { maxIterations?: number; input?: Record<string, unknown> } = {},
): Promise<Capture> {
  const agent = build(
    createAgent({
      provider: scripted(script) as never,
      model: 'mock',
      maxIterations: options.maxIterations ?? 6,
      reactMode,
    }),
  ).build();
  const result: AgentRunResult = await agent.run({ message: 'go', ...options.input });
  return capture(agent.getSnapshot()!, result);
}

async function chartRun(chart: FlowChart, message: string): Promise<Capture> {
  const executor = new FlowChartExecutor(chart);
  await executor.run({ input: { message } });
  return capture(executor.getSnapshot() as unknown as Snapshot);
}

const WEATHER: LLMToolSchema = {
  name: 'weather',
  description: 'Get weather for a city',
  inputSchema: { type: 'object', properties: { city: { type: 'string' } } },
};

// ─── the scenarios — every collision-free shape the conformance suite drives ──

const SCENARIOS: Record<string, (createAgent: CreateAgent) => Promise<Capture>> = {
  'agent-dynamic-static-tool': (createAgent) =>
    agentRun(createAgent, 'dynamic', TOOL_THEN_DONE, (a) =>
      a.system('you are a bot').tool(tool('alpha_tool')),
    ),
  'agent-grouped-static-tool': (createAgent) =>
    agentRun(createAgent, 'dynamic-grouped', TOOL_THEN_DONE, (a) =>
      a.system('you are a bot').tool(tool('alpha_tool')),
    ),
  'agent-dynamic-graph-hop': (createAgent) =>
    agentRun(createAgent, 'dynamic', TOOL_THEN_DONE, (a) =>
      a.system('you are a bot').skillGraph(graphOf()),
    ),
  'agent-grouped-graph-hop': (createAgent) =>
    agentRun(createAgent, 'dynamic-grouped', TOOL_THEN_DONE, (a) =>
      a.system('you are a bot').skillGraph(graphOf()),
    ),
  'agent-stepped-skill': (createAgent) =>
    agentRun(createAgent, 'dynamic', [call('c1', 'lookup'), answer('done'), answer('done')], (a) =>
      a.system('bot').skillGraph(
        skillGraph({
          skills: [
            defineSkill({
              id: 'refund',
              description: 'refunds',
              body: 'REFUND_BODY',
              tools: [tool('lookup'), tool('charge')],
              steps: [
                { tool: 'lookup', note: 'find the order first' },
                { tool: 'charge', note: 'refund the charge' },
              ],
            } as never),
          ],
          start: 'refund',
          steps: [],
          check: 'off',
        }),
      ),
    ),
  'agent-parked-map': (createAgent) =>
    agentRun(createAgent, 'dynamic', TOOL_THEN_DONE, (a) =>
      a.system('bot').skillGraph(graphOf()).maps({ renewalGrace: 1 }),
    ),
  'agent-wrap-up': (createAgent) =>
    agentRun(
      createAgent,
      'dynamic',
      [call('c1', 'alpha_tool'), call('c2', 'alpha_tool'), call('c3', 'alpha_tool')],
      (a) => a.system('bot').tool(tool('alpha_tool')),
      { maxIterations: 2 },
    ),
  'agent-tool-forced': async (createAgent) => {
    const parse = (value: unknown): { ok: true; value: { ok: boolean } } => ({
      ok: true,
      value: value as { ok: boolean },
    });
    const agent = createAgent({
      provider: scripted([
        { content: '', toolCalls: [{ id: '1', name: 'respond_with_schema', args: { ok: true } }] },
      ]) as never,
      model: 'mock',
    })
      .system('bot')
      .outputSchema({ safeParse: parse } as never, {
        strategy: 'tool-forced',
        jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } } },
      })
      .build();
    const result = await agent.run({ message: 'go' });
    return capture(agent.getSnapshot()!, result);
  },
  // A provider beside a static tool and a skill — three sources, no shared name.
  'agent-provider-three-sources': (createAgent) =>
    agentRun(
      createAgent,
      'dynamic',
      [
        call('c1', 'probe'),
        call('c2', 'calc'),
        call('c3', 'read_skill', { id: 'alpha' }),
        answer('done'),
      ],
      (a) =>
        a
          .system('bot')
          .tool(tool('calc'))
          .skillGraph(graphOf())
          .toolProvider(staticTools([tool('probe')])),
    ),
  // The skill-scoped provider: out of the offer, out of dispatch, then in.
  'agent-scoped-provider': (createAgent) =>
    agentRun(
      createAgent,
      'dynamic',
      [
        call('c1', 'refund_tool'),
        call('c2', 'read_skill', { id: 'billing' }),
        call('c3', 'refund_tool'),
        answer('done'),
      ],
      (a) =>
        a
          .system('bot')
          .skill(defineSkill({ id: 'billing', description: 'billing questions', body: 'B' }))
          .toolProvider(skillScopedTools('billing', [tool('refund_tool')])),
    ),
  // Two skills sharing ONE Tool reference (documented-legal): one implementation,
  // two declarations — nothing is contested, nothing may be reported.
  'agent-shared-tool-reference': async (createAgent) => {
    const shared = tool('shared_tool');
    return agentRun(
      createAgent,
      'dynamic',
      [
        call('c1', 'read_skill', { id: 'desk-a' }),
        call('c2', 'shared_tool'),
        call('c3', 'read_skill', { id: 'desk-b' }),
        call('c4', 'shared_tool'),
        answer('done'),
      ],
      (a) =>
        a
          .system('bot')
          .skill(
            defineSkill({
              id: 'desk-a',
              description: 'desk a',
              body: 'A',
              tools: [shared],
            } as never),
          )
          .skill(
            defineSkill({
              id: 'desk-b',
              description: 'desk b',
              body: 'B',
              tools: [shared],
            } as never),
          ),
    );
  },
  // `.toolsFromActiveSkill()` — a scoped tool rides only after activation.
  'agent-from-active-skill': (createAgent) =>
    agentRun(
      createAgent,
      'dynamic',
      [call('c1', 'read_skill', { id: 'desk' }), call('c2', 'desk_tool'), answer('done')],
      (a) =>
        a
          .system('bot')
          .skill(
            defineSkill({
              id: 'desk',
              description: 'a desk',
              body: 'DESK',
              tools: [tool('desk_tool')],
            } as never),
          )
          .toolsFromActiveSkill(),
    ),
  // The findings ledger (9.101.0) — the ONE armed scenario: a basis on two
  // calls, the first result's standing on the second call, and a JSON answer
  // carrying the second result's standing under the top-level `_findings`.
  // The parser refuses every key it does not know, so the run passes only
  // because the reserved key was peeled before the judge (the peel is on the
  // record: `llmLatestContent` is the peeled JSON, `history` is the emission).
  'agent-findings': (createAgent) =>
    agentRun(
      createAgent,
      'dynamic',
      [
        call('c1', 'alpha_tool', {
          q: 'nodes',
          _findings: { basis: 'exploratory', expect: 'low' },
        }),
        call('c2', 'alpha_tool', {
          q: 'node-1',
          _findings: {
            basis: 'direct',
            expect: 'high',
            previous: [
              {
                toolCallId: 'c1',
                standing: 'fact',
                sought: true,
                assertions: [
                  { subject: { kind: 'node', id: 'node-1' }, predicate: 'state', value: 'up' },
                ],
              },
            ],
          },
        }),
        answer(
          JSON.stringify({
            done: true,
            _findings: { previous: [{ toolCallId: 'c2', standing: 'noise' }] },
          }),
        ),
      ],
      (a) =>
        a
          .system('bot')
          .tool(tool('alpha_tool'))
          .findings()
          .outputSchema(
            {
              parse: (value: unknown) => {
                if (value === null || typeof value !== 'object' || Array.isArray(value))
                  throw new Error('not an object');
                const unknown = Object.keys(value as object).filter((k) => k !== 'done');
                if (unknown.length > 0) throw new Error(`unknown keys: ${unknown.join(',')}`);
                return value as { done: boolean };
              },
            } as never,
            { retries: 0 },
          ),
    ),
  // The findings ledger with a JUDGE (9.104.0, `.findings({ judge })`) — the
  // third armed scenario: the `agent-findings` script with a scripted
  // classifier judging each of the two results (`c1` noise against the
  // declared proposition, `c2` fact against the question). What it adds
  // over `agent-findings` is exactly the second source's rows —
  // `judgment:c1` after `basis:c1`, `judgment:c2` after `basis:c2` — and
  // the two `findings.judged` events; the model's own rows, the served
  // piece and the wire are the bytes `agent-findings` records (policy A:
  // nothing is served from a judgment). Generated ALONE with the 17 copied
  // aside and `cmp`-equal after.
  'agent-findings-judge': (createAgent) =>
    agentRun(
      createAgent,
      'dynamic',
      [
        call('c1', 'alpha_tool', {
          q: 'nodes',
          _findings: {
            basis: 'exploratory',
            expect: 'low',
            proposition: 'every node is up',
            predicts: 'a list with no down node',
          },
        }),
        call('c2', 'alpha_tool', {
          q: 'node-1',
          _findings: {
            basis: 'direct',
            expect: 'high',
            previous: [
              {
                toolCallId: 'c1',
                standing: 'fact',
                sought: true,
                assertions: [
                  { subject: { kind: 'node', id: 'node-1' }, predicate: 'state', value: 'up' },
                ],
              },
            ],
          },
        }),
        answer(
          JSON.stringify({
            done: true,
            _findings: { previous: [{ toolCallId: 'c2', standing: 'noise' }] },
          }),
        ),
      ],
      (a) =>
        a
          .system('bot')
          .tool(tool('alpha_tool'))
          .findings({
            judge: mockClassifier([
              {
                model: 'jev-1.13.0',
                answers: {
                  standing: {
                    type: 'choice',
                    choice: 'noise',
                    confidence: 0.59,
                    probabilities: { fact: 0.0, noise: 0.69, open: 0.3, 'ruled-out': 0.01 },
                  },
                  tests_subject: { type: 'noul', noul: 0.19 },
                },
                usage: { inputTokens: 494, outputTokens: 68 },
                latencyMs: 212,
              },
              {
                model: 'jev-1.13.0',
                answers: {
                  standing: {
                    type: 'choice',
                    choice: 'fact',
                    confidence: 0.81,
                    probabilities: { fact: 0.9, noise: 0.05, open: 0.05, 'ruled-out': 0.0 },
                  },
                  tests_subject: { type: 'noul', noul: 0.88 },
                },
                usage: { inputTokens: 480, outputTokens: 66 },
                latencyMs: 180,
              },
            ]),
          })
          .outputSchema(
            {
              parse: (value: unknown) => {
                if (value === null || typeof value !== 'object' || Array.isArray(value))
                  throw new Error('not an object');
                const unknown = Object.keys(value as object).filter((k) => k !== 'done');
                if (unknown.length > 0) throw new Error(`unknown keys: ${unknown.join(',')}`);
                return value as { done: boolean };
              },
            } as never,
            { retries: 0 },
          ),
    ),
  // The findings ledger under a WINDOW (9.102.0) — the second armed scenario:
  // eight calls under `slidingWindow({ keepRecentTurns: 2 })`, two results
  // declared facts (`c1` on the second call, `c3` on the fourth), one noise
  // (`c2`) and one ruled-out (`c4`). The fact turns are held by
  // `'ledger-fact'` past the keep window; the noise and ruled-out turns are
  // collapsed on the wire and then leave oldest-first, each with its
  // standing on the record (`droppedStandings`).
  'agent-findings-window': (createAgent) =>
    agentRun(
      createAgent,
      'dynamic',
      [
        call('c1', 'alpha_tool', { q: 'nodes', _findings: { basis: 'exploratory' } }),
        call('c2', 'alpha_tool', {
          q: 'node-1',
          _findings: {
            basis: 'direct',
            previous: [
              {
                toolCallId: 'c1',
                standing: 'fact',
                sought: true,
                assertions: [
                  { subject: { kind: 'node', id: 'node-1' }, predicate: 'state', value: 'up' },
                ],
              },
            ],
          },
        }),
        call('c3', 'alpha_tool', {
          q: 'node-2',
          _findings: { basis: 'direct', previous: [{ toolCallId: 'c2', standing: 'noise' }] },
        }),
        call('c4', 'alpha_tool', {
          q: 'node-3',
          _findings: {
            basis: 'direct',
            previous: [
              {
                toolCallId: 'c3',
                standing: 'fact',
                sought: true,
                assertions: [
                  { subject: { kind: 'node', id: 'node-2' }, predicate: 'state', value: 'down' },
                ],
              },
            ],
          },
        }),
        call('c5', 'alpha_tool', {
          q: 'node-4',
          _findings: {
            basis: 'exploratory',
            previous: [{ toolCallId: 'c4', standing: 'ruled-out', line: 'node-3 was up' }],
          },
        }),
        call('c6', 'alpha_tool', { q: 'node-5', _findings: { basis: 'exploratory' } }),
        call('c7', 'alpha_tool', { q: 'node-6', _findings: { basis: 'exploratory' } }),
        call('c8', 'alpha_tool', { q: 'node-7', _findings: { basis: 'exploratory' } }),
        answer('done'),
      ],
      (a) =>
        a
          .system('bot')
          .tool(tool('alpha_tool'))
          .findings()
          .window(slidingWindow({ keepRecentTurns: 2 })),
      { maxIterations: 10 },
    ),
  // The towers (9.110.0, `.findings()` beside `.namesAndNumbersFromEvidence()`)
  // — the fifth armed scenario, and the only one with BOTH doors: a probe
  // whose results carry DATA tokens; call 2 rules the first result out AND
  // passes its value as an argument (the dispatch moment: one contingent
  // row on `c2`, served back on the answer call under `contingent (read off
  // the record):`);
  // a JSON answer declaring the second result noise and quoting its value
  // (the answer moment: one row `declaredOn: 'answer'`). The instruction
  // carries `FINDINGS_CONTINGENT_LINE` here and on no `.findings()`-only
  // reference. Generated ALONE with the 20 copied aside and `cmp`-equal after.
  'agent-findings-contingent': (createAgent) => {
    const RESULTS: Record<string, string> = {
      p1: 'fc1/7 state=down sw-01',
      'fc1/7': 'fc2/9 state=up sw-01',
    };
    const probe = defineTool({
      name: 'probe',
      description: 'the probe tool',
      inputSchema: { type: 'object', properties: { q: { type: 'string' } } },
      execute: (args: Record<string, unknown>) =>
        RESULTS[String(args.q)] ?? `nothing for ${String(args.q)}`,
    } as never);
    return agentRun(
      createAgent,
      'dynamic',
      [
        call('c1', 'probe', { q: 'p1', _findings: { basis: 'exploratory', expect: 'low' } }),
        call('c2', 'probe', {
          q: 'fc1/7',
          _findings: {
            basis: 'direct',
            previous: [{ toolCallId: 'c1', standing: 'ruled-out', line: 'p1 is not the port' }],
          },
        }),
        answer(
          JSON.stringify({
            done: true,
            port: 'fc2/9',
            _findings: { previous: [{ toolCallId: 'c2', standing: 'noise' }] },
          }),
        ),
      ],
      (a) =>
        a
          .system('bot')
          .tool(probe)
          .findings()
          .namesAndNumbersFromEvidence({ posture: 'assist' })
          .outputSchema(
            {
              parse: (value: unknown) => {
                if (value === null || typeof value !== 'object' || Array.isArray(value))
                  throw new Error('not an object');
                const unknown = Object.keys(value as object).filter(
                  (k) => k !== 'done' && k !== 'port',
                );
                if (unknown.length > 0) throw new Error(`unknown keys: ${unknown.join(',')}`);
                return value as { done: boolean; port: string };
              },
            } as never,
            { retries: 0 },
          ),
    );
  },
  // Tool choice by classifier (9.105.0, `.toolChoice({ serve: { top: 2 } })`)
  // — the fourth armed scenario: four static tools and a skill (so
  // `read_skill` is a door), a scripted classifier ranking a different pair
  // on each of three calls, the model calling a served tool, then a
  // NARROWED-AWAY tool (a miss: the off-wire dispatch answers it, the next
  // call serves the full wire), then answering. What it adds over the
  // unarmed shape is the `toolChoices` key (pick · outcome per call), the
  // narrowed `dynamicToolSchemas` on the calls that narrowed, and the
  // sizes that follow. Generated ALONE with the 18 copied aside and
  // `cmp`-equal after.
  'agent-tool-choice': (createAgent) =>
    agentRun(
      createAgent,
      'dynamic',
      [call('c1', 'charge'), call('c2', 'lookup'), call('c3', 'ship'), answer('done')],
      (a) =>
        a
          .system('bot')
          .tool(tool('lookup'))
          .tool(tool('charge'))
          .tool(tool('ship'))
          .tool(tool('invoice'))
          .skill(defineSkill({ id: 'billing', description: 'billing', body: 'B' }))
          .toolChoice({
            classifier: mockClassifier([
              rank('charge', 'lookup'),
              rank('ship', 'invoice'),
              rank('ship', 'charge'),
              rank('invoice', 'lookup'),
            ]),
            serve: { top: 2 },
          }),
    ),
  'agent-ontology': (createAgent) =>
    agentRun(
      createAgent,
      'dynamic',
      [call('c1', 'lookup_port', { q: 'p1' }), answer('p1 is down')],
      (a) =>
        a
          .system('bot')
          .tool(tool('lookup_port'))
          .ontology(
            defineOntology({
              id: 'fleet',
              version: '1',
              sources: {
                inventory: { meaning: 'the switch inventory export', configured: true },
                syslog: { meaning: 'the syslog archive' },
              },
              nodes: {
                port: {
                  meaning: 'a physical switch port',
                  aliases: ['interface'],
                  sources: [{ source: 'inventory', via: ['lookup_port'], coverage: 'all ports' }],
                },
                port_error_rate: { meaning: 'CRC errors per minute on a port', unit: 'errors/min' },
                outage_ticket: {
                  meaning: 'an open incident about a port',
                  sources: [{ source: 'syslog' }],
                },
              },
              edges: [
                {
                  from: 'port_error_rate',
                  to: 'port',
                  relation: 'measured-on',
                  meaning: 'the port it counts',
                },
              ],
            }),
          ),
    ),
  llmcall: async () => {
    const one = LLMCall.create({ provider: scripted([answer('done')]) as never, model: 'mock' })
      .system('you are a probe')
      .build();
    await one.run({ message: 'the one turn that went out' });
    return capture(one.getSnapshot()! as unknown as Snapshot);
  },
  'message-api-chart': () =>
    chartRun(
      buildMessageApiChart({
        provider: scripted([answer('done')]) as never,
        model: 'mock',
        systemPrompt: 'you are a tutor',
        tools: [WEATHER],
        getRunId: () => 'run-message-api-reference',
      }),
      'weather in paris?',
    ),
  'agent-message-api-chart-one-turn': () =>
    chartRun(
      buildAgentMessageApiChart({
        provider: scripted([answer('sunny')]) as never,
        model: 'mock',
        systemPrompt: 'you are a tutor',
        tools: [WEATHER],
        getRunId: () => 'run-agent-message-api-reference',
      }),
      'weather in paris?',
    ),
  // The inputs layer (honesty layer 2), armed by a REGISTERED tool that
  // declares `askOrAssume` — the model leaves the period out and the library
  // fills the declared default. See the header for what the two hold.
  'agent-arguments-assume': (createAgent) =>
    agentRun(createAgent, 'dynamic', RULED_THEN_DONE, (a) =>
      a.system('bot').tool(ruledSearchLogs()),
    ),
  // …and beside `.limitsTravelWithTheAnswer()`, which none of the 21 earlier
  // references arms: the answer carries the "Assumed" block.
  'agent-arguments-assume-limits': (createAgent) =>
    agentRun(createAgent, 'dynamic', RULED_THEN_DONE, (a) =>
      a.system('bot').tool(ruledSearchLogs()).limitsTravelWithTheAnswer(),
    ),
  // Honesty step 4 — the batch ask: the model leaves an `ask`-ruled period
  // out, the library asks the person before anything runs (the paused leg),
  // and the answer resumes the batch (the resumed leg). See the header.
  'agent-arguments-ask': (createAgent) => askRun(createAgent, false),
  'agent-arguments-ask-resumed': (createAgent) => askRun(createAgent, true),
  // Honesty step 5 — declared sources: the model says the period came from the
  // person's words, the declared phrase checks the quote out, the call runs. See
  // the header.
  'agent-arguments-sources': (createAgent) => sourcesRun(createAgent),
  // …and declared sources WITHOUT the findings ledger (step 5, round 1 of the
  // bench fixes): `_findings` with `from` alone on the ruled tool.
  'agent-arguments-sources-only': (createAgent) => sourcesRun(createAgent, false),
  // Honesty step 7b — the results layer, armed by `.resultsLayer()` over a tool
  // whose results declare their period (no ToolPeriod). See the header.
  'agent-results-period': (createAgent) =>
    agentRun(createAgent, 'dynamic', PERIOD_THEN_DONE, (a) =>
      a.system('bot').tool(periodDeclaringBackupRuns()).resultsLayer(),
    ),
  // Honesty step 6 (the answer layer): the stepped-skill scenario's twin, armed.
  'agent-answer-layer': (createAgent) =>
    agentRun(createAgent, 'dynamic', [call('c1', 'lookup'), answer('done'), answer('done')], (a) =>
      a
        .system('bot')
        .skillGraph(
          skillGraph({
            skills: [
              defineSkill({
                id: 'refund',
                description: 'refunds',
                body: 'REFUND_BODY',
                tools: [tool('lookup'), tool('charge')],
                steps: [
                  { tool: 'lookup', note: 'find the order first' },
                  { tool: 'charge', note: 'refund the charge' },
                ],
              } as never),
            ],
            start: 'refund',
            steps: [],
            check: 'off',
          }),
        )
        .answerLayer(),
    ),
  // Code in an answer: a code-running call, its program shown back byte for
  // byte under `code: 'match'`, and the attachment armed. See the header.
  'agent-script-artifact': (createAgent) =>
    agentRun(
      createAgent,
      'dynamic',
      [
        // `compute`, not `run_code`: the normaliser reads `run_…` as a run id.
        call('c1', 'compute', { code: 'print(41 + 1)' }),
        answer('It printed 42.\n\n```python\nprint(41 + 1)\n```'),
      ],
      (a) =>
        a
          .system('bot')
          .tool(
            codeRunnerTool({
              name: 'compute',
              runner: {
                id: 'fixed',
                start: () =>
                  Promise.resolve({
                    id: 's1',
                    execute: () =>
                      Promise.resolve({ ok: true, exitCode: 0, stdout: '42', stderr: '' }),
                    stop: () => Promise.resolve(),
                  }),
              },
            }),
          )
          .namesAndNumbersFromEvidence({ code: 'match' })
          .scriptTravelsWithTheAnswer(),
    ),
  // The time layer's clock (step T3): the results-layer scenario's tool under
  // `.time()` and `.limitsTravelWithTheAnswer()`, with the run's `now` passed
  // (a default `now` is a clock nothing can normalise by key). See the header.
  'agent-time-clock': (createAgent) =>
    agentRun(
      createAgent,
      'dynamic',
      PERIOD_THEN_DONE,
      (a) =>
        a
          .system('bot')
          .tool(periodDeclaringBackupRuns())
          .time({ zone: 'America/Los_Angeles' })
          .limitsTravelWithTheAnswer(),
      { input: { time: { now: '2026-09-26T10:05:00Z' } } },
    ),
};

// ─── normalisation — only what differs between two runs of ONE configuration ──

/** A digest: the receipt's run-salted 16-hex fingerprints, or a full sha256. */
const DIGEST = /^(?:[0-9a-f]{16}|[0-9a-f]{64})$/;
const RUN_ID = /^run_[0-9a-z_-]+$/i;
/** Keys whose values are clocks or run-minted identifiers. `requestId` (honesty step 4): a
 *  typed ask's stamp carries the agent's run id, a clock; none of the earlier references holds
 *  one, so adding it moved none of them. */
const VOLATILE_KEYS = new Set([
  'runId',
  'traceId',
  'timestamp',
  'at',
  'conversationId',
  'requestId',
]);
/** …and every clock reading, whatever it is called (`turnStartMs`, `startedAt`). */
const CLOCK_KEY = /(?:Ms|At)$/;

function normalise(value: unknown, key?: string): unknown {
  if (key !== undefined && (VOLATILE_KEYS.has(key) || CLOCK_KEY.test(key))) return '<volatile>';
  if (typeof value === 'string') {
    if (DIGEST.test(value)) return '<digest>';
    if (RUN_ID.test(value)) return '<run-id>';
    return value;
  }
  if (Array.isArray(value)) return value.map((v) => normalise(v));
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      out[k] = normalise((value as Record<string, unknown>)[k], k);
    }
    return out;
  }
  return value;
}

type HistoricalCommit = { overwrite: Record<string, unknown>; trace: unknown[] };

/** The contingent findings fixture has one native answer witness added since its archived capture. */
function removeContingentAnswerWitness(
  snapshot: Snapshot,
  projectedLog: readonly HistoricalCommit[],
): void {
  const key = 'sourceLinkRows';
  const commitIndex = 50;
  const traceIndex = 4;
  const row = {
    kind: 'source-link',
    version: 1,
    linkBasis: 'match',
    check: 'value-found',
    consumer: 'call-llm#58',
    output: { key: 'llmLatestContent', checkedIn: 'written', span: [21, 26] },
    input: { key: 'history', element: 4 },
  };
  const commit = snapshot.commitLog[commitIndex]!;
  const projected = projectedLog[commitIndex]!;
  expect(commit).toMatchObject({ stageId: 'sf-route', runtimeStageId: 'sf-route#59' });
  expect(commit.trace[traceIndex]).toEqual({ path: key, verb: 'set' });
  expect(commit.trace.filter(({ path }) => path === key)).toHaveLength(1);
  expect(commit.overwrite[key]).toEqual([row]);
  expect(commit.updates).not.toHaveProperty(key);
  expect(snapshot.commitLog[commitIndex - 1]?.runtimeStageId).toBe(row.consumer);
  expect((commit.overwrite.llmLatestContent as string).slice(21, 26)).toBe('fc2/9');
  expect(projected.overwrite[key]).toEqual([row]);
  expect(projected.trace[traceIndex]).toEqual({ path: key, verb: 'set' });
  delete projected.overwrite[key];
  projected.trace.splice(traceIndex, 1);
}

/**
 * The argument question carries a random once-only id since its archived captures (`core/consentRequest.ts` ·
 * `mintAnswerRecord`): written in the commit that asks, cleared in the commit that uses the answer.
 */
function removeAnswerRecord(
  snapshot: Snapshot,
  projectedLog: readonly HistoricalCommit[],
  answered: boolean,
): void {
  const key = 'pausedRequest';
  const at = snapshot.commitLog.flatMap(({ trace }, index) =>
    trace.some(({ path }) => path === key) ? [index] : [],
  );
  expect(at).toHaveLength(1);
  const commit = snapshot.commitLog[at[0]!]!;
  expect(commit.stageId).toBe('tool-calls');
  expect(commit.trace.filter(({ path }) => path === key)).toEqual([{ path: key, verb: 'set' }]);
  if (answered) expect(commit.overwrite[key]).toBeUndefined();
  else
    expect(commit.overwrite[key]).toEqual({
      id: expect.stringMatching(/^[0-9a-f]{64}$/) as string,
      nonce: expect.stringMatching(/^[0-9a-f]{32}$/) as string,
    });
  const projected = projectedLog[at[0]!]!;
  delete projected.overwrite[key];
  projected.trace = projected.trace.filter((row) => (row as { path?: unknown }).path !== key);
}

/** What a scenario is judged by: the whole log, and the served view of every epoch. */
function projection(snapshot: Snapshot, scenario?: string): unknown {
  const epochs = epochLocations(snapshot);
  const record = normalizeCallOccurrences(
    normalise({
      commitLog: JSON.parse(
        JSON.stringify(legacyMessageInjectionLog(snapshot.commitLog, snapshot.initialState)),
      ),
      served: epochs.map(({ epoch }) => ({
        epoch,
        view: JSON.parse(JSON.stringify(servedAt(snapshot, epoch) ?? null)),
      })),
    }),
  );
  const prior = record as { commitLog: HistoricalCommit[] };
  removeVerifiedSourceLinkConsumers(snapshot, prior.commitLog, epochs);
  if (scenario === 'agent-findings-contingent')
    removeContingentAnswerWitness(snapshot, prior.commitLog);
  if (scenario === 'agent-arguments-ask' || scenario === 'agent-arguments-ask-resumed')
    removeAnswerRecord(snapshot, prior.commitLog, scenario === 'agent-arguments-ask-resumed');
  return prior;
}

const REFERENCE_DIR = new URL('./reference/', import.meta.url);
const DEFAULT_STANDING = JSON.parse(
  readFileSync(new URL('./default-answer-standing.json', import.meta.url), 'utf8'),
) as {
  readonly projections: Readonly<Record<string, string | undefined>>;
  readonly answers: Readonly<Record<string, { before: string; after: string } | undefined>>;
};
const OCCURRENCE_REFERENCE_DIR = new URL('call-occurrence/', REFERENCE_DIR);
const OCCURRENCE_REFERENCE = new URL('additions.json', OCCURRENCE_REFERENCE_DIR);
const SERVED_ROW_REFERENCE = new URL('served-row-writer/served-row-additions.json', REFERENCE_DIR);
const CACHE_DECISION_REFERENCE = new URL('cache-decision/cache-decision-edits.json', REFERENCE_DIR);
const V15_NATIVE_REFERENCE_DIR = new URL('./reference/v15-native-cohort/', import.meta.url);
const V15_NATIVE_CAPTURES = new Map(
  (
    JSON.parse(readFileSync(new URL('MANIFEST.json', V15_NATIVE_REFERENCE_DIR), 'utf8'))
      .captures as {
      case: string;
      additions: NativeWindowAddition[];
    }[]
  ).map((capture) => [capture.case, capture.additions]),
);
const NATIVE_RECORD_CASES = new Set([
  'agent-answer-layer',
  'agent-arguments-ask-resumed',
  'agent-arguments-ask',
  'agent-arguments-assume-limits',
  'agent-arguments-assume',
  'agent-arguments-sources-only',
  'agent-arguments-sources',
  'agent-dynamic-graph-hop',
  'agent-dynamic-static-tool',
  'agent-findings-contingent',
  'agent-findings-judge',
  'agent-findings-window',
  'agent-findings',
  'agent-from-active-skill',
  'agent-grouped-graph-hop',
  'agent-grouped-static-tool',
  'agent-ontology',
  'agent-parked-map',
  'agent-provider-three-sources',
  'agent-results-period',
  'agent-scoped-provider',
  'agent-script-artifact',
  'agent-shared-tool-reference',
  'agent-stepped-skill',
  'agent-time-clock',
  'agent-tool-choice',
  'agent-tool-forced',
  'agent-wrap-up',
]);
const NATIVE_REFERENCE_DIR = new URL('./reference/v14-native-components/', import.meta.url);
const FINDINGS_REFERENCE_DIR = new URL('./reference/findings-reference-context/', import.meta.url);
const FINDINGS_REFERENCE_CASES = new Set([
  'agent-findings',
  'agent-findings-judge',
  'agent-findings-window',
  'agent-findings-contingent',
  'agent-arguments-sources',
]);
const SOURCE_CONTRACT_REFERENCE_DIR = new URL(
  './reference/source-contract-projection/',
  import.meta.url,
);
const SOURCE_CONTRACT_REFERENCE_CASES = new Set([
  'agent-arguments-sources',
  'agent-arguments-sources-only',
]);
const ASSEMBLED_REFERENCE_DIR = new URL('./reference/v15-assembled-cohort/', import.meta.url);
const ASSEMBLED_REFERENCE_CASES = new Set([
  'agent-stepped-skill',
  'agent-scoped-provider',
  'agent-answer-layer',
]);
const referencePath = (name: string): URL => {
  if (ASSEMBLED_REFERENCE_CASES.has(name)) return new URL(`${name}.json`, ASSEMBLED_REFERENCE_DIR);
  return new URL(
    `${name}.json`,
    V15_NATIVE_CAPTURES.has(name)
      ? V15_NATIVE_REFERENCE_DIR
      : SOURCE_CONTRACT_REFERENCE_CASES.has(name)
      ? SOURCE_CONTRACT_REFERENCE_DIR
      : FINDINGS_REFERENCE_CASES.has(name)
      ? FINDINGS_REFERENCE_DIR
      : NATIVE_RECORD_CASES.has(name)
      ? NATIVE_REFERENCE_DIR
      : REFERENCE_DIR,
  );
};
const UPDATE = process.env.AF_TOOLS_REFERENCE === 'update';
const UPDATE_SERVED_ROWS = process.env.AF_TOOLS_REFERENCE === 'update-served-rows';
const UPDATE_CACHE_DECISION = process.env.AF_TOOLS_REFERENCE === 'update-cache-decision';
const UPDATE_CASES = new Set(
  (process.env.AF_TOOLS_REFERENCE_CASES ?? '').split(',').filter(Boolean),
);

// ─── the law ─────────────────────────────────────────────────────────

describe('byte-identity — exact whole-record contract for native component ownership', () => {
  for (const [name, drive] of Object.entries(SCENARIOS)) {
    it(name, async () => {
      const off = await drive(createWithStandingOff);
      const { snapshot } = off;
      const additions = V15_NATIVE_CAPTURES.get(name);
      if (additions) assertNativeReadWindowMetadata(snapshot, additions);
      const observed = projection(snapshot, name);
      const path = referencePath(name);
      expect(existsSync(path), `no reference for ${name}`).toBe(true);
      const reference: unknown = JSON.parse(readFileSync(path, 'utf8'));
      const captured = existsSync(OCCURRENCE_REFERENCE)
        ? readFileSync(OCCURRENCE_REFERENCE, 'utf8')
        : '{}';
      const prior = JSON.parse(captured) as Record<string, OccurrenceAddition[]>;
      const servedRows = JSON.parse(
        existsSync(SERVED_ROW_REFERENCE) ? readFileSync(SERVED_ROW_REFERENCE, 'utf8') : '{}',
      ) as Record<string, ServedRowAddition[]>;
      const cacheDecisionEdits = JSON.parse(
        existsSync(CACHE_DECISION_REFERENCE)
          ? readFileSync(CACHE_DECISION_REFERENCE, 'utf8')
          : '{}',
      ) as Record<string, CacheDecisionEdit[]>;
      const cacheEdits = cacheDecisionEdits[name];
      if ((UPDATE || UPDATE_SERVED_ROWS || UPDATE_CACHE_DECISION) && !UPDATE_CASES.has(name))
        throw new Error(
          `Reference update requires an explicit AF_TOOLS_REFERENCE_CASES entry: ${name}`,
        );
      if (UPDATE_CACHE_DECISION) {
        // Only the cache decision's families may move (`cache-decision-reference.ts`);
        // `cacheDecisionEditsBetween` refuses any other difference.
        const before = withServedRowAdditions(
          withStandingEvidence(withOccurrenceAdditions(reference, prior[name] ?? []), name),
          servedRows[name] ?? [],
        );
        const edits = cacheDecisionEditsBetween(before, observed);
        if (edits.length === 0) delete cacheDecisionEdits[name];
        else cacheDecisionEdits[name] = edits;
        mkdirSync(new URL('.', CACHE_DECISION_REFERENCE), { recursive: true });
        writeFileSync(CACHE_DECISION_REFERENCE, cacheDecisionReferenceText(cacheDecisionEdits));
        return;
      }
      if (UPDATE_SERVED_ROWS) {
        const additions = servedRowAdditions(observed);
        const expected = withCacheDecisionEdits(
          withStandingEvidence(withOccurrenceAdditions(reference, prior[name] ?? []), name),
          cacheEdits,
        );
        expect(observed).toEqual(withServedRowAdditions(expected, additions));
        if (additions.length === 0) delete servedRows[name];
        else servedRows[name] = additions;
        writeFileSync(SERVED_ROW_REFERENCE, servedRowReferenceText(servedRows));
        return;
      }
      const servedAdditions = servedRows[name] ?? [];
      if (UPDATE) {
        // Entry and settlement addresses are owned by the standing-evidence overlay.
        const additions = occurrenceAdditions(observed).filter(
          ([path]) =>
            !(
              path[0] === 'commitLog' &&
              path[2] === 'overwrite' &&
              (path[3] === 'enteredToolCalls' || path[3] === 'settledToolCalls')
            ),
        );
        const expected = withCacheDecisionEdits(
          withStandingEvidence(withOccurrenceAdditions(reference, additions), name),
          cacheEdits,
        );
        expect(observed).toEqual(withServedRowAdditions(expected, servedAdditions));
        if (additions.length === 0) return;
        const digest = (value: string) => createHash('sha256').update(value).digest('hex');
        mkdirSync(OCCURRENCE_REFERENCE_DIR, { recursive: true });
        const updated = occurrenceReferenceText({ ...prior, [name]: additions });
        writeFileSync(OCCURRENCE_REFERENCE, updated);
        console.info(
          `[occurrence reference update] ${name}: ${digest(captured)} -> ${digest(updated)}`,
        );
        return;
      }
      const expected = withCacheDecisionEdits(
        withStandingEvidence(withOccurrenceAdditions(reference, prior[name] ?? []), name),
        cacheEdits,
      );
      expect(observed).toEqual(withServedRowAdditions(expected, servedAdditions));

      const current = await drive(Agent.create);
      if (additions) assertNativeReadWindowMetadata(current.snapshot, additions);
      const currentProjection = projection(current.snapshot, name);
      const fingerprint = DEFAULT_STANDING.projections[name];
      if (fingerprint === undefined) {
        expect(currentProjection).toEqual(expected);
      } else {
        const currentText = `${JSON.stringify(
          withoutExecutionReceipt(
            withoutServedRows(withoutCacheDecisionEdits(currentProjection, cacheEdits)),
            name,
          ),
          null,
          2,
        )}\n`;
        expect(createHash('sha256').update(currentText).digest('hex')).toBe(fingerprint);
      }

      const answer = DEFAULT_STANDING.answers[name];
      if (answer === undefined) expect(current.answer).toBe(off.answer);
      else expect({ before: off.answer, after: current.answer }).toEqual(answer);
    });
  }

  it('qualifies exactly the named standing-evidence cases', () => {
    expect(standingEvidenceCases).toEqual([
      'agent-answer-layer',
      'agent-arguments-ask',
      'agent-arguments-ask-resumed',
      'agent-arguments-assume',
      'agent-arguments-assume-limits',
      'agent-arguments-sources',
      'agent-arguments-sources-only',
      'agent-findings',
      'agent-findings-contingent',
      'agent-findings-judge',
      'agent-findings-window',
    ]);
  });

  it('the normalisation is stable: two runs of one configuration project identically', async () => {
    // The guard on the guard. If a run-minted value slipped past the
    // normaliser, every reference would fail on the next machine and the
    // failure would look like a behaviour change. Two live runs of the same
    // shape must agree before any reference is trusted.
    const a = projection(
      (await SCENARIOS['agent-provider-three-sources']!(createWithStandingOff)).snapshot,
    );
    const b = projection(
      (await SCENARIOS['agent-provider-three-sources']!(createWithStandingOff)).snapshot,
    );
    expect(a).toEqual(b);
  });
});

// Keep `flowChart` referenced: a chart built inline is the shape both message
// API scenarios exercise through the exported builders.
void flowChart;
