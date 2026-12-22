**Mixed** — a contract for checking the exact answer before delivery.
Map: `types.ts` declares the authored checks, bounds and report vocabulary;
`outputSchema.ts` declares the answer's shape (`.outputSchema()`: the parser
port, its default instruction, and the parse every caller applies).
Walker: `evidence.ts` resolves bounded parcels under the run's existing scope;
`toolLedger.ts` hands the check this run's tool calls as one frozen parcel.
Fold: `validate.ts` derives a verdict from explicit checks and evidence availability;
`agentChecks.ts` turns the agent's own checks' verdicts into rows of that report.

The host supplies the comparisons. This folder supplies no domain rules,
query engine, model judge, artifact store, or repair loop. It reuses the
existing artifact port and schema parser. `core/agent/stages/answerValidation.ts`
owns when validation runs; the final stage owns delivery and memory capture.

The validator receives a detached, frozen JSON value. Its canonical serialized
form is the value considered for delivery, including when a schema transforms
the input. A callback cannot return replacement content. Reports identify that
candidate by digest and record dispositions separately from artifact reads.

Each evidence resolver is scoped to one invocation, checks metadata before a
verifying store read, and closes on completion or cancellation. Missing and
foreign refs remain indistinguishable. Application stores and callbacks are
trusted ports; time and size limits are not a CPU or process-memory sandbox.

Without configuration the agent mounts none of this boundary. With it, both
modes suppress draft tokens and withhold `stream.llm_end.content` with the
`contentWithheld` marker. Enforce refuses failed or unverified reports; observe
permits delivery with the report available for inspection. The Story recorder
uses the delivered canonical content at `agent.turn_end` in either mode. Other
diagnostics can still contain the original model candidate; this does not
replace redaction.

## Which tools ran — `context.toolCalls`

The check also reads this run's tool calls: `name`, `callId` and `outcome`
(`ok` / `error` / `not-run`), never arguments or results. The ledger is tracked
state of the run that owns the check (`AgentState.toolCallLedger`). Enabling
either `answerValidation` or `negativeClaims` records each call beside its
`stream.tool_end` bracket (`src/core/agent/stages/toolCalls/observation/observationsOperations.ts` · `emitToolEnd`).
Each run has its own ledger. It is read at the moment of the check
(`toolLedger.ts` · `ledgerAtCheck`). `complete: false` says the list may
disagree with what the run did: past `limits.maxToolCalls`, an oversized name or
id, a call still open (its `tool_start` with no `tool_end`), a tool that
declared `pending` (even when a size or column check rejects the resumed result),
a reply whose calls never went out (a cut-off or wrapped-up
turn), a `resumeOnError`
leg, or a resumed checkpoint written before ledgers existed. It fails closed: a
check that reads the list while it is incomplete gets `unverified`
(`tool-calls-incomplete`) whatever it returns, so read it only when the rule
needs it (destructuring it in the parameter list counts as a read). It lists the model's own calls; a
call a tool makes from inside itself is that tool's work.

The rule "the answer presents code, but no code-execution tool ran":

```ts
const presentedCodeWasExecuted: AnswerValidationOptions<{ text: string }> = {
  id: 'presented-code-was-executed',
  version: '1',
  mode: 'enforce',
  validate(answer, context) {
    // The parser already required `text`; this is the check that always runs.
    const checks: AnswerCheck[] = [{ id: 'answer-is-text', disposition: 'checked-pass' }];
    if (!answer.text.includes('```')) {
      // No code shown: nothing to hold, and the tool list is never read — a
      // check that reads an incomplete list is refused as unverified.
      checks.push({ id: 'code-was-executed', disposition: 'not-applicable' });
      return { checks };
    }
    const executed = context.toolCalls.calls.some(
      (call) => call.name === 'run_code' && call.outcome === 'ok',
    );
    checks.push({
      id: 'code-was-executed',
      disposition: executed ? 'checked-pass' : 'checked-fail',
      ...(!executed && { reason: 'code was presented but never executed' }),
    });
    return { checks };
  },
};
```

Runnable: `examples/features/99-guard-presented-code.ts`. Over `streamHandler` +
`agUi()` a refusal sends no `TEXT_MESSAGE_CONTENT` and ends in `RUN_ERROR` with
`code: 'ERR_ANSWER_VALIDATION'` (`test/ag-ui/answer-validation-guard.test.ts`);
over `nodeHost` / `httpHost` it is a 422 with the same code.

## The agent's own checks — `agentChecks`

**Why.** `.claims()` and `.namesAndNumbersFromEvidence()` only record: a
contradicted typed field or an invented value files a finding, and the answer
is delivered. `agentChecks: ['claims', 'names-and-numbers']` makes each of
their verdicts a ROW of this report, so `enforce` withholds the answer and the
existing delivery boundary (draft suppression, the final guard,
`AnswerValidationError`) does the rest. No new blocking verb: refusing stays
with this door and with `rails` (`docs/design/honesty/README.md` § 8).

`agentChecks.ts` owns the mapping, and only the mapping:

- `claimChecksOf` judges the CANONICAL candidate this validation delivers, so a
  transforming schema is judged as delivered. It asks the claim seam's own
  selection (`integrity/unsupported-claim/check.ts` · `compareClaim`) and its
  delivery verdict (`integrity/unsupported-claim/delivered.ts` ·
  `judgeDeliveredClaim`), so a row never accuses where the detector does not
  (a matrix property in `test/answer-validation/agentChecks.test.ts` pins it).
  Values are compared after one declared normalization
  (`integrity/unsupported-claim/evaluate.ts` · `compareClaimValues`: text in
  NFC, trimmed, white space collapsed — case agrees only for a word of more
  than three letters with the same letters in another case, `ß` never `ss`,
  a rule that cannot know where case carries meaning (`Polish`/`polish`
  agree); a number and a plain decimal string by value; a unit only against
  the same unit, written exactly; a currency, separators, a dot-grouped
  number, a date or a time only as written; a list with a hole never; text
  that differs in no letter — case, marks, compatibility forms — never
  contradicts).
  The contract is unscoped — `(entity, field)` rows from ANY tool, with no
  scope or age check, and any result carrying the semantics marker settles a
  fact — so any reading may be forged or stale, and the row obeys ONE law: a
  reading can only withhold. With no reading the claim is not checked
  (`not-applicable`), and one more reading, anywhere, never makes the row
  more permissive (a monotonicity property pins it). Contradiction with ANY
  value read → `checked-fail`, whatever else was read — a found contradiction
  is never relabelled unverified, and stays one when readings are added. Agreement → `not-applicable`: agreement verifies
  nothing, an absence a tool declared (`known(null)`) included.
  `unreachable` (withheld, fail closed): readings that differ where the
  answer contradicts none of them; a reading
  that settled the fact only as unknown, `null` or `'unknown'` (doubt words
  read after the same normalization) beside the answer's value; doubt on both
  sides; values of kinds that cannot be compared safely ("could not
  compare", never a contradiction); a value or reading that is not a
  well-formed `Claim`. Omitted or declined (`null`, `'unknown'`, an unknown
  `Claim`) → `not-applicable`. The detector's legacy ledger maps agreement
  and doubt to `checked-pass`; the row maps neither to a pass.
- `'negative-claims'` rows (`agent:negative-claims:…`) are not built here but
  in `core/agent/stages/answerValidation.ts`, from the typed
  `.negativeClaims({ field, tools })` check. While typed `.negativeClaims()`
  is armed the name is added to `agentChecks` automatically, so the rows are
  in the report whether or not the app listed it. Listing it adds one thing:
  `build()` refuses when typed `.negativeClaims()` is not configured.
- `evidenceCheckOf` reads the gate's verdict on the SAME delivered candidate:
  the gate is handed over as an `EvidenceJudge` bound to the evidence the run
  read (`core/agent/stages/answerEvidence.ts`, a per-scope `WeakMap`, never
  state, read only when that Route stage answers `'final'`), and asked of the
  canonical JSON. Never the verdict on the model's draft: an output schema can
  transform the draft (1200 read, 9750 delivered).
  No verdict (the gate never judged it) → `unreachable`; so is an answer
  longer than the gate reads — the gate classifies its first 20,000 words and
  numbers and only COUNTS the rest (`EvidenceVerdict.unread`), and the row's
  reason names that count. A clean pass →
  `not-applicable`: a membership pass never supports (the standing fold's
  law), so the gate can withhold an answer and never make a report pass.

Three limits, stated in the user docs and pinned by `contract:` tests in
`test/answer-validation/agentChecksDelivery.test.ts`: a fact whose value
changes during the run (a polled status, a balance before and after a write)
is withheld, because every reading counts — settle it once, split before and
after into separate fields, or keep it out of `.claims()`; the claim ledger
(`claimFacts`) is THIS run's reads, so a follow-up turn answering from an
earlier run's read has a `not-applicable` claim row — not checked; the host's
checks decide; and the gate's `minDigits` floor (default 4) means a short bare
number is never looked up, so an invented `999` clears the evidence row.

**No agent row is ever `checked-pass`.** The agent's checks can withhold an
answer and never verify one, so only the host's own checks make a report
`passed`. Known also requires an enforcing comparison supporting every draft
value. Shape checks never establish that support. In `validate.ts`,
a row that claims to pass is refused as `agent-check-error`, like a throw.

Rows never carry a value from the answer or a tool result — counts and the
field names the app declared only, never the contract's `entity` (which an app
may build per user) — because `answerValidation` is not a name the redaction
vocabulary keeps out. `validate.ts` runs the row builder on the same
frozen candidate as the callback, before it; a throw, a listed check with
no builder, or a row claiming `checked-pass` is `agent-check-error` (unverified). Host check ids starting
`agent:` are refused while rows are on (refuse-by-domain: the two id sets
cannot collide). `core/agent/builder/assembly/contracts.ts` refuses a listed check
whose builder call is missing.

## Claim prerequisites — `checkClaimRequirements`

This pure helper checks a host-authored, nonempty list of requirement references
for one exact claim, finding and window. It uses Foottrace's public structural
reader and returns an `AnswerCheck` plus matched `RequirementResult.id` selectors.
Those selectors are not artifact references: they never populate `evidenceRefs`
because this helper performs no artifact read.

Every expected obligation must have an exact satisfied binding. Any unresolved
report in that same finding/window affecting the claim blocks it, including an
extra obligation or another report for an already satisfied requirement. Other
claims and historical windows cannot satisfy this binding. Missing obligations
return `unreachable/not-collected`; an otherwise matching obligation available
only in a foreign finding/window returns `unreachable/incompatible`. Malformed
receipt sets return `unreachable/invalid-data`. Matching selectors are sorted;
if several reports are unresolved, the first by result ID supplies the reason.
Malformed host policies throw a fixed error with code
`ERR_CLAIM_REQUIREMENT_POLICY`. Policies are closed own-data JSON objects bounded
to 16 KiB, 16 distinct requirement references, 512 characters per opaque
reference, and 128 for `claimRef` so the check fits answer validation's ID limit.

`checked-pass` means only that the supplied producer reports meet these
prerequisites. The caller must authenticate their producer, query/run/scope,
authorized receipt access, time validity and domain meaning, including whether a
producer's nested checks justify its stated result. Neither structural admission
nor this helper authenticates a producer or checks a measured value. Executable
actions and permission to disclose remain host decisions.

In `.answerValidation()`, return this check only when the candidate asserts the
corresponding fact. A host may check an explicit unknown attribution as
`not-applicable` while independently checking its measured latency. An asserted
attribution with missing mapping is unreachable and enforce mode withholds that
candidate; it does not project or rewrite it. A safe candidate with a verified
latency and explicit unknown attribution can still pass. Use the existing output
middleware before validation if the host needs to render its own bounded values.
This helper mounts no agent stage, changes no existing mode, performs no IO and
does not compare values or inspect prose.

## Required candidate fields

Declare `requiredPaths` to require comparisons on selected fields. Each entry is
a non-root JSON Pointer into the canonical candidate. The application's check
must compare that value, naming its evidence in `comparedWith` for a pass.
A check that compares a whole container may declare `whole: true` to cover
its descendants. A parent type check cannot cover any of them.
A missing field or skipped comparison leaves the path unverified. The report
lists the missing paths, and enforce mode withholds the reply. An explicit
contradiction still makes the result failed.

For user-visible prose composed from comparison results, use an output schema
that projects only the fields the application checks. Render from those fields
after the enforcing run completes and send that rendering through the host's
reply channel. The agent's typed boundary continues to deliver canonical JSON.

## Parser history

Route owns the one application parse of each candidate under answer validation.
When reliability has already parsed the same text with that parser on the same
provider call, Route takes its result. A new invocation, a different response
or an output middleware replacement cannot inherit it. Typed time checks keep
their stricter admission rules. The accepted value is detached before handing
control back to application code. A failed parse never reaches the validator.

`parserHistory` links the final successful schema attempt to the report's
existing check rows. Each `checkIndex` is zero-based. Use the linked row's
`path` to identify the field. Only the comparison outcome is copied. No draft,
candidate or additional field name enters the saved diagnostic. A library
composition after parsing can make a field incomparable. A comparison with
the tool's own argument or original return has no answer field to compare.

The comparison is between the JSON input to the app parser (after output
middleware and any reserved envelope removal) and its result. Formatting and
object key order do not matter. Types do. Addition and removal refer to path
presence, including when a present value is null. An ambiguous or lossy
source, an unsupported path or absence on both sides yields `unknown`. Missing
history also means unknown. `assessAnswer` reopens only the recorded outcomes
with their attempt and row positions intact. These outcomes never supply
support, change a standing or authorize delivery.
