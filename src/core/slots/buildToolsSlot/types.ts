import type { LLMToolSchema } from '../../../provider-contract/types.js';
import type { ReadSkillFor } from '../composeSkillCatalog.js';
import type { StepPlanFor } from '../../../injection-engine/skillSteps.js';
import type { ToolClaim } from '../../agent/buildToolRegistry.js';
import type { ToolProvider } from '../../../tools/toolProvider.js';
import type { ServedToolParties } from '../commitServedTools.js';
import type { ProviderToolCache } from '../discoverTools.js';
import type { Classifier } from '../../../classify/types.js';
import type { ZoneName } from '../../../time/zone.js';

/** The private state shared by the slot and dispatch for this component only. */
export interface ToolsSlotRuntime {
  readonly providerToolCache?: ProviderToolCache;
  readonly servedTools?: ServedToolParties;
  readonly integrityLedger?: {
    current: import('../../../integrity/disposition/ledger.js').DispositionLedger | undefined;
  };
}

/**
 * Declared sources WITHOUT the findings ledger: each RULED schema gains the
 * reserved `_findings` argument carrying `from` alone
 * (`findings/reserved.ts` · `withSourcesArgument`); every other schema is
 * served as it was. The SAME list when nothing changed — a wire with no ruled
 * tool commits the bytes it always did.
 */

export interface ToolsSlotConfig {
  /** The native owner established that no role policy governs skill visibility. */
  readonly unrestrictedSkills?: boolean;
  /** Tool registry exposed to the LLM. Empty → empty slot (LLMCall case). */
  readonly tools: readonly LLMToolSchema[];
  /**
   * Registration-time owner stamps by tool name (9.60.0) — the identity
   * edges `Tool.owner` declared. The record then attributes a registry
   * tool to its OWNING subsystem instead of deriving `source:'registry'`.
   * Absent or unmatched → exactly today's bytes.
   */
  readonly toolOwners?: ReadonlyMap<string, import('../../../tools/tools.js').ToolOwner>;
  /**
   * The mount kernel's map cards (9.60.0) — id + owned tool names, for the
   * compose-seam integrity backstop below. Present only when `.maps()` is
   * mounted; absent → the backstop never runs, byte-identical.
   */
  /** Private component ports captured from the actual stage scope. */
  readonly runtime?: (scope: object) => ToolsSlotRuntime;
  readonly mountedMaps?: ReadonlyArray<{
    readonly id: string;
    readonly toolNames: readonly string[];
  }>;
  /**
   * Optional `ToolProvider` consulted PER-ITERATION (Block A5 follow-up).
   * When set, the slot calls `provider.list(ctx)` each iteration with
   * the current `{ iteration, activeSkillId, identity, signal }`.
   * Provider-supplied tool schemas are MERGED with the static `tools`
   * registry — both flow to the LLM. This is what makes Dynamic ReAct's
   * tool list reshape per iteration.
   */
  readonly toolProvider?: ToolProvider;
  /**
   * The identity the CALLER named for the run this scope belongs to — the same
   * fact a tool's `ctx.identity` carries — or `undefined` when the run's
   * identity was derived. An ACCESSOR: the chart is built once and the caller
   * changes per run. Fills `ToolDispatchContext.callerIdentity`; absent → the
   * field is never set, byte-identical.
   */
  readonly callerIdentity?: (
    scope: object,
  ) => { tenant?: string; principal?: string; conversationId: string } | undefined;
  /**
   * Every build-time claimant per tool name (9.92.0) — `buildToolRegistry`'s
   * `toolClaimants`. Read for two things: the party a STATIC-list schema
   * belongs to (a `.tool()`, a framework auto-attach, an always-visible
   * skill's tool), and the claimants that never reached this epoch's merge
   * (a scoped skill's tool while the skill is inactive, a held-out step tool,
   * the framework's `skip_step` between tenures) so a dead claim can be named.
   * Absent — the message-API charts — and every static schema is `registry`.
   */
  readonly toolClaimants?: ReadonlyMap<string, readonly ToolClaim[]>;
  /**
   * Rebuild `read_skill`'s SCHEMA for this iteration's cursor (8.5.0).
   *
   * A role filter narrows the enum. For graph agents the description also names
   * which ids the gate will actually grant from where the cursor stands. Without it
   * the menu advertised every registered skill on every iteration while the gate
   * admitted a subset, so the model was routinely offered ids it would be refused.
   *
   * Substituted by NAME in Compose, so dispatch is untouched: the tool-calls handler
   * resolves executables from `registryByName`, never from the schema list.
   */
  readonly readSkillFor?: ReadSkillFor;
  /** Budget cap (chars). Default: 2000. Set from the public door as
   *  `contextBudget.tools` on `AgentOptions`. */
  readonly budgetCap?: number;
  /**
   * The frozen step plans, keyed by skill id (9.18.0) — set only when ≥1
   * registered skill declares `steps`. While a stepped tenure is active and
   * unfinished (`scope.stepPointer`, threaded by the mount mappers), Compose
   * narrows the OFFER to the current step: the stepped skill's own tools
   * that are not the current step's tool are held out of the request, the
   * current step's tool description leads with the `[Step k of n — <note>]`
   * banner (a rebuilt schema copy substituted BY NAME — the `read_skill`
   * precedent, so dispatch is untouched), and `skip_step` is appended.
   *
   * The escape hatches STAY OFFERED (house law): `read_skill`,
   * `list_skills`, every OTHER active skill's tools, the baseline `.tool()`
   * registry, provider tools. The hold-out applies only to names whose SOLE
   * active owner is the stepped skill — a name another active source also
   * carries (the same Tool reference shared across skills, a provider) is
   * somebody's escape hatch and is never pulled; a baseline `.tool()` can
   * never even collide (that overlap is refused at Agent build). Absent
   * plan / absent pointer / complete procedure → this path is
   * byte-identical to today.
   */
  readonly stepPlanFor?: StepPlanFor;
  /**
   * THE FINDINGS LEDGER IS ARMED (9.101.0, `.findings()`) — present ONLY
   * then, and only ever `true`. When present, every schema on the committed
   * wire list gains the reserved optional `_findings` property
   * (`findings/reserved.ts · withFindingsArgument`) at the ONE decoration
   * site: after `mergeWire`, before `scope.toolSchemas` is written. Absent —
   * the default — and the committed list is the merged list, byte for byte.
   *
   * The decoration is stable: mutable result IDs are served in the call's
   * request-only DATA, outside this slot and its cached tool contract.
   */
  readonly findings?: true;
  /**
   * THE INPUTS LAYER IS ARMED (honesty layer 2) — present ONLY then, only
   * ever `true`. Every served schema whose WINNING implementation declares
   * `askOrAssume` is rebuilt at the ONE decoration site, one step before
   * `withFindingsArgument` (`arguments/serve/schema.ts` · `withArgumentRules`): each
   * `assume`-ruled argument leaves `required` and its property says the rule.
   * Absent, nothing is decorated — a ruled tool on an agent without the layer
   * is refused at dispatch, and a sentence promising a fill would be false.
   */
  readonly inputsLayer?: true;
  /**
   * DECLARED SOURCES ARE ARMED (honesty layer 2, `.findings({ argumentSources:
   * true })` or `.inputsLayer({ argumentSources: true })`) — present ONLY
   * then, only ever `true`, and only beside `inputsLayer`. At the same
   * decoration site, a schema whose WINNING implementation carries argument
   * rules (`tools/declare.ts` · `carriesRules`) gets `from`: beside
   * `findings`, the ledger's `_findings` variant with `from`
   * (`findings/reserved.ts` · `withFindingsArgument`'s `from`); without it,
   * the reserved argument with `from` alone (`withSourcesArgument`). An `ask`
   * rule's sentence also names `_findings.from` (`arguments/serve/schema.ts` ·
   * `ASK_SOURCES_SENTENCE`). Every other schema keeps its decoration — the
   * ledger's base by reference, or none. Absent → the decoration it always was.
   */
  readonly argumentSources?: true;
  /**
   * THE TIME LAYER IS ARMED (`.time()`) — present ONLY then. At the same
   * decoration site the slot composes the ONE
   * served time line from the tools it really serves — first the run clock
   * (`agent/arguments/serve/clock.ts` · `clockSentence`, every request, G16; mount
   * arg `timeClock`), then (`timeWindowsLine`) each window the reader SETTLED this turn in
   * each period tool's own form, each quote still pending, and the window the
   * person set in the app's time control (`time.window`; on every request,
   * with or without a period tool served, and with or without `inputsLayer`
   * — a fact about the person's turn, G14) — and writes it to
   * `timeLine` as `{ iteration, text }`; the mount carries it to `callLLM`,
   * which appends it LAST to the request, never to history. The tool schemas
   * are not touched. Reads two mount args under this gate only, `timeClock`
   * (`agent/buildAgentChart.ts` · `timeClockArg`) and `timeWindows`
   * (`time/windows.ts` · `readerWindowsOf` — absent on a turn with none).
   * `appZone` is the app's `.time({ zone })`. `reader` — the reader is armed
   * (`.time({ reader })`, step T6b) beside `inputsLayer`: the line is written EVERY composition
   * (`''` when there is nothing to say), so a slot that does not re-run never
   * serves a stale one; without it only a line with something to say is
   * written (the control window alone).
   */
  readonly timeWindows?: { readonly appZone?: ZoneName; readonly reader?: true };
  /**
   * THE TIME LAYER IS ARMED (`.time()`, step T8) — present ONLY then, and only
   * beside `inputsLayer`. The same site appends the turn's time limits
   * (`agent/arguments/serve/clock.ts` · `timeLimitsLine`, which renders them) to the
   * ONE served time line, from one mount arg, `timeLimits` — unrendered facts
   * (`coverage/timeLimitFacts.ts` · `timeLimitFactsOf` — absent on a turn
   * whose reads match what was asked).
   * Without the reader the line is written only when it says something; the
   * iteration stamp keeps an older one from being served.
   */
  readonly timeLimits?: true;
  /**
   * TOOL CHOICE BY CLASSIFIER IS ARMED (9.105.0, `.toolChoice()`) — present
   * ONLY then. Compose then asks `classifier` which of the merged wire's
   * tools (minus the doors) answers the current step, files the pick under
   * `toolChoices` BEFORE `scope.toolSchemas` is written, and — under `top` —
   * commits the top-N plus the doors as the served list, at the ONE
   * decoration site, so the receipt hashes and `servedView` rebuilds the
   * narrowed list by construction. The pick is awaited: the stage returns a
   * promise under this gate and stays synchronous without it. Reads three
   * mount args under this gate only: `userMessage`, `priorToolChoices` (the
   * parent's rows, a frozen input the slot never writes), `wrapUpAsked` and
   * `toolsOffAfterRevision`.
   * The module that asks is loaded through `import()` — an unarmed agent
   * never loads it.
   */
  readonly toolChoice?: {
    readonly classifier: Classifier;
    /** Serve the top-N plus the doors; absent = advisory only (the full wire). */
    readonly top?: number;
    readonly alwaysServe?: readonly string[];
  };
}

export interface ToolsSubflowState {
  [k: string]: unknown;
}
