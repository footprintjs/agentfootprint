import { sourceSchemasOnWire } from '../../agent/sourceContract.js';
import type { TypedScope } from 'footprintjs';
import type { LLMToolSchema } from '../../../provider-contract/types.js';
import { INJECTION_KEYS } from '../../../lib/conventions.js';
import type { InjectionRecord } from '../../../recorders/core/types.js';
import { COMPOSITION_KEYS } from '../../../recorders/core/types.js';
// Writes the context recorder derives its events from — relayed under a policy.
import { setEventSource } from '../../../redaction/runRedaction.js';
import type { ActiveInjection } from '../../../injection-engine/types.js';
import { composeSkillCatalog, staticSkillCandidates } from '../composeSkillCatalog.js';
import type { TurnRoute } from '../../../injection-engine/routingPolicy.js';
import { composeViolationsOf } from '../../../integrity/invariant-violation/check.js';
import { fileIntegrityFindings } from '../../agent/integrityFindings.js';
import {
  currentStepOf,
  pointerOf,
  skipStepDescription,
  stepBannerPrefix,
  stepInProgress,
  type StepPointerCarrier,
} from '../../../injection-engine/skillSteps.js';
import type { Tool } from '../../../tools/tools.js';
import type { ToolParty } from '../../../tools/toolParty.js';
import { wireCollisions, reportShadowedTools, type WireCandidate } from '../wireCollisions.js';
import { commitServedTools } from '../commitServedTools.js';
import { composeSlot, fnv1a, formatOverflowWarning, slotOverflow, truncate } from '../helpers.js';
import {
  ownsReservedArgument,
  withFindingsArgument,
  withSourcesArgument,
} from '../../agent/findings/reserved.js';
import type { ToolChoiceEntry } from '../../agent/toolChoice/types.js';
import type { ReaderWindows } from '../../../time/bind.js';
import type { ServedClock } from '../../agent/arguments/serve.js';
import type { TimeLimitFacts } from '../../../semantics/coverage/timeLimitFacts.js';
import { mergeWire } from './mergeWire.js';
import type { PreparedToolsSlot } from './prepare.js';
import type { ToolsSlotConfig, ToolsSubflowState } from './types.js';
import { loadWireRules, type RulesOnWire } from './wireRules.js';

/**
 * The rules' serve options for a schema that will CARRY `_findings.from`
 * under declared sources (`agent/arguments/serve/schema.ts` · `ServeOptions`) — one
 * frozen value, handed per schema.
 */
const SOURCES_SERVED = Object.freeze({ sources: true as const });

const FRAMEWORK_PARTY: ToolParty = { channel: 'framework' };

/** Shared empty hold-out — the no-step iterations never allocate. */
const EMPTY_NAME_SET: ReadonlySet<string> = new Set();

export function makeComposeStage(config: ToolsSlotConfig, prepared: PreparedToolsSlot) {
  const {
    budgetCap,
    staticTools,
    defaultHiddenSkillIds,
    readSkillFor,
    toolProvider,
    stepPlanFor,
    toolClaimants,
    toolChoice,
    frameworkSkipStep,
    skipStepSchemaTemplate,
  } = prepared;
  // Dedup latch for the human-facing warning, scoped to THIS built chart:
  // a 20-iteration ReAct loop must not print 20 identical warnings. The
  // typed `context.budget_pressure` event still fires every iteration and
  // carries the per-iteration truth.
  let warnedOverflow = false;
  // Same latch discipline for the provider↔skill tool-name shadow warning (8.7.0):
  // one console line per offending NAME per built chart. The typed event is unlatched.
  const warnedShadow = new Set<string>();

  // Stage 2 — Compose: merges static + provider + per-skill schemas
  // into the tool slot. Pure compute, sync, fast. Reads provider tools
  // from `providerToolCache.current` populated by the Discover stage.
  const composeStage = (scope: TypedScope<ToolsSubflowState>): void | Promise<void> => {
    const runtime = config.runtime?.(scope);
    const providerToolCache = runtime?.providerToolCache;
    const servedTools = runtime?.servedTools;
    const resolvedHidden =
      scope.$getArgs<{ hiddenSkillIds?: readonly string[] }>().hiddenSkillIds ??
      defaultHiddenSkillIds;
    const args = scope.$getArgs<{
      iteration?: number;
      currentSkillId?: string;
      turnRoute?: TurnRoute;
      stepPointer?: StepPointerCarrier;
      timeWindows?: ReaderWindows;
      timeClock?: ServedClock;
      timeLimits?: TimeLimitFacts;
      userMessage?: string;
      priorToolChoices?: readonly ToolChoiceEntry[];
      wrapUpAsked?: boolean;
      toolsOffAfterRevision?: boolean;
    }>();
    const iteration = args.iteration ?? 1;

    // Active Injections — read once, up front: the step hold-out's ownership
    // rule and the per-skill schema readmission below both consume it.
    const activeInjections =
      (scope.$getValue('activeInjections') as readonly ActiveInjection[] | undefined) ?? [];

    // ── Per-step narrowing (9.18.0) ──────────────────────────────────
    // The pointer arriving here is THIS iteration's: the Injection Engine
    // re-keyed it and the mount mappers carry the fresh alias
    // (`nextStepPointer ?? stepPointer` — the nextSkillCursor pattern), so
    // the offer narrows on the very iteration a tenure begins. Absent
    // plan/pointer, or a complete procedure → every variable below is
    // undefined/empty and the compose path is byte-identical to today.
    const stepPointer = stepPlanFor ? pointerOf(args.stepPointer) : undefined;
    const stepPlan = stepPointer !== undefined ? stepPlanFor?.(stepPointer.skillId) : undefined;
    const stepNow =
      stepPlan !== undefined && stepInProgress(stepPointer)
        ? currentStepOf(stepPointer!, stepPlan)
        : undefined;
    // The hold-out: the stepped skill's own tools that are not the current
    // step's tool — MINUS every name another ACTIVE source also carries.
    // A shared name is somebody's escape hatch; the sequence owns only what
    // the stepped skill alone brought (the escape-hatches-stay house law).
    // The two live co-owners are OTHER active skills (the same Tool
    // reference shared across `tools:[]` arrays) and provider tools; a
    // baseline `.tool()` sharing a skill tool's name is REFUSED at Agent
    // build (`validateToolNameUniqueness` — ambiguous dispatch), so it can
    // never reach this rule.
    let stepHoldOut: ReadonlySet<string> = EMPTY_NAME_SET;
    if (stepNow !== undefined && stepPointer !== undefined && stepPlan !== undefined) {
      const ownedByOthers = new Set<string>();
      for (const inj of activeInjections) {
        if (inj.id === stepPointer.skillId) continue;
        for (const t of inj.inject.tools ?? []) ownedByOthers.add(t.schema.name);
      }
      if (toolProvider && providerToolCache) {
        for (const t of providerToolCache.current) ownedByOthers.add(t.schema.name);
      }
      const holdOut = new Set<string>();
      for (const name of stepPlan.toolNames) {
        if (name !== stepNow.tool && !ownedByOthers.has(name)) holdOut.add(name);
      }
      stepHoldOut = holdOut;
    }
    // The banner — a rebuilt schema copy substituted BY NAME (the
    // `read_skill` precedent), so dispatch is untouched and nothing else in
    // the list moves.
    const bannered = (schema: LLMToolSchema): LLMToolSchema =>
      stepNow !== undefined && schema.name === stepNow.tool
        ? {
            ...schema,
            description: `${stepBannerPrefix(stepPointer!, stepNow)}${schema.description}`,
          }
        : schema;

    const { schemas: substituted, withheldSkillIds } = composeSkillCatalog(
      staticTools,
      readSkillFor,
      resolvedHidden,
      args.currentSkillId,
      args.turnRoute,
      toolClaimants,
    );
    // Step narrowing over the STATIC list (9.18.0): hold out the stepped
    // skill's other tools (sole-owner names only — see stepHoldOut), lead the
    // current step's tool with the banner. No step in progress → the exact
    // array from the line above, untouched.
    const steppedTools =
      stepNow !== undefined
        ? substituted.filter((t) => !stepHoldOut.has(t.name)).map(bannered)
        : substituted;

    // ── PARK HOLD-OUT (9.59.0) — the mount kernel's own axis ────────────
    // A parked map's tools come off the wire here, in the STATIC list, which
    // is the only place they can be reached on the default posture.
    //
    // With `scopeTools` false (the default for flat graphs) a
    // skill's tools are pre-loaded into the static registry and ride from
    // iteration 1 whatever the cursor says. So suppressing the ACTIVE set —
    // which is all parking used to do — stopped the prompt fragment and left
    // all four tool schemas riding: the wire did not merely stay silent about
    // the park, it contradicted it, showing the model tools for a skill whose
    // instructions had just vanished.
    //
    // This is NOT a change to the `scopeTools` default. The two dials are orthogonal and always were: `scopeTools`
    // answers "do this map's tools follow the CURSOR?", parking answers "is
    // this map talking at all?" — the kernel's whole thesis is that those are
    // different questions. Absent the kernel the set is empty and this line
    // returns the same array it was given.
    const parkedToolNames =
      (scope.$getValue('parkedToolNames') as readonly string[] | undefined) ?? [];
    const parkHoldOut = parkedToolNames.length > 0 ? new Set(parkedToolNames) : undefined;
    const tools =
      parkHoldOut !== undefined
        ? steppedTools.filter((t) => !parkHoldOut.has(t.name))
        : steppedTools;

    const ownerOf =
      config.toolOwners ?? new Map<string, import('../../../tools/tools.js').ToolOwner>();
    // The tool NAME behind each injection record, by index (9.105.0): a
    // record's `sourceId` is the owner or the skill, so the narrowing below
    // needs its own list to know which record is which tool.
    const injectionNames: string[] = tools.map((t) => t.name);
    const injections: InjectionRecord[] = tools.map((t, i) => {
      const summary = `${t.name}: ${t.description}`;
      // `source: 'registry'` — tools configured at build time via
      // `.tool(...)` are baseline API flow (the static tool list sent
      // to the LLM), NOT context engineering. Skills / Instructions
      // that gate tools dynamically tag their injections with their
      // flavor below.
      // A registration-time owner stamp (9.60.0) wins over the derived
      // default: the record then names the OWNING subsystem instead of the
      // tool's own name, which is what lets a checker ask "who owns X"
      // without a slot pass having run.
      const owner = ownerOf.get(t.name);
      return {
        contentSummary: truncate(summary, 80),
        contentHash: fnv1a(`tool:${t.name}:${t.description}`),
        slot: 'tools',
        source: owner?.kind ?? 'registry',
        ...(owner !== undefined ? { sourceId: owner.id } : { sourceId: t.name }),
        reason: owner !== undefined ? `owned by ${owner.kind} '${owner.id}'` : 'tool registry',
        rawContent: summary,
        position: i,
      };
    });

    const providerSchemas: LLMToolSchema[] = [];
    const providerCandidates: WireCandidate[] = [];
    const providerParty: ToolParty = {
      channel: 'provider',
      ...(toolProvider?.id !== undefined && { id: toolProvider.id }),
    };
    if (toolProvider && providerToolCache) {
      for (const t of providerToolCache.current) {
        // PARK HOLD-OUT, the same rule the registry list above and the
        // dynamic list below already apply. A provider tool sharing a parked
        // map's owned name used to merge here unfiltered and ride the wire,
        // and the compose-seam backstop further down could only REPORT it —
        // so parking, whose whole contract is that a parked map contributes
        // nothing by any route, leaked through exactly one of the three.
        //
        // It has to be filtered here rather than by the provider itself:
        // `ToolDispatchContext` carries the active skill but nothing about
        // engagement standing, so a `ToolProvider` cannot see that a map was
        // parked and this is the only layer that can.
        //
        // Not the same thing as the provider-wins-the-wire law on
        // `reportShadowedTools` below. That governs two ACTIVE sources
        // genuinely disagreeing about which schema should win. A parked map
        // is not competing — it is not talking at all.
        if (parkHoldOut?.has(t.schema.name) === true) continue;
        // Never held out by the STEP narrowing (a provider is an active
        // owner, so its names are excluded from stepHoldOut by construction)
        // — but a provider serving the CURRENT step's tool still gets the
        // banner the model reads.
        const schema = bannered(t.schema);
        providerSchemas.push(schema);
        providerCandidates.push({ schema, party: providerParty, tool: t });
        const summary = `${schema.name}: ${schema.description}`;
        injectionNames.push(schema.name);
        injections.push({
          contentSummary: truncate(summary, 80),
          contentHash: fnv1a(`tool:provider:${schema.name}`),
          slot: 'tools',
          source: 'registry',
          sourceId: schema.name,
          reason: `tool provider${toolProvider.id ? ` '${toolProvider.id}'` : ''}`,
          rawContent: summary,
          position: tools.length + providerSchemas.length - 1,
        });
      }
    }

    // Active Injections targeting the tools slot (Skills with tools=[…]),
    // read up top. An autoActivate STEPPED skill readmits through here, so
    // the step hold-out filters this source too — by the same sole-owner
    // rule (a name in stepHoldOut is provably the stepped skill's alone).
    const dynamicSchemas: LLMToolSchema[] = [];
    const dynamicCandidates: WireCandidate[] = [];
    for (const inj of activeInjections) {
      const injTools = inj.inject.tools;
      if (!injTools || injTools.length === 0) continue;
      for (const tool of injTools) {
        if (stepNow !== undefined && stepHoldOut.has(tool.schema.name)) continue;
        // A parked map's tools never ride, by whichever route they arrive.
        if (parkHoldOut?.has(tool.schema.name) === true) continue;
        const schema = bannered(tool.schema);
        dynamicSchemas.push(schema);
        // The implementation is the REGISTRY's reference for (name, skill), not
        // the object on the active injection: `activeInjections` is committed
        // state, and what comes back from scope is a copy. Identity has to be
        // judged on the one reference `buildToolRegistry` kept.
        const claimed = toolClaimants
          ?.get(schema.name)
          ?.find((c) => c.channel === 'skill' && c.id === inj.id)?.tool;
        dynamicCandidates.push({
          schema,
          party: { channel: 'skill', id: inj.id },
          tool: claimed ?? (tool as unknown as Tool),
        });
        const summary = `${schema.name}: ${schema.description}`;
        injectionNames.push(schema.name);
        injections.push({
          contentSummary: truncate(summary, 80),
          contentHash: fnv1a(`tool:${inj.flavor}:${inj.id}:${schema.name}`),
          slot: 'tools',
          source: inj.flavor,
          sourceId: inj.id,
          reason: `${inj.flavor} '${inj.id}' unlocked tool '${schema.name}'`,
          rawContent: summary,
          position: tools.length + providerSchemas.length + dynamicSchemas.length - 1,
        });
      }
    }

    // ── skip_step: offered ONLY while a step is in progress (9.18.0) ──
    // Dispatchable all along (buildToolRegistry auto-attached it), but its
    // schema enters the request here, description naming the current step,
    // the remaining count and the declared onSkip policy. No step → no
    // schema, no record — an agent between procedures offers exactly what
    // it always did.
    const stepSchemas: LLMToolSchema[] = [];
    if (stepNow !== undefined && stepPointer !== undefined && stepPlan !== undefined) {
      const skipSchema: LLMToolSchema = {
        ...skipStepSchemaTemplate!,
        description: skipStepDescription(stepPointer, stepPlan),
      };
      stepSchemas.push(skipSchema);
      const summary = `${skipSchema.name}: ${skipSchema.description}`;
      injectionNames.push(skipSchema.name);
      injections.push({
        contentSummary: truncate(summary, 80),
        contentHash: fnv1a(`tool:skill:${stepPointer.skillId}:${skipSchema.name}`),
        slot: 'tools',
        source: 'skill',
        sourceId: stepPointer.skillId,
        reason:
          `skill '${stepPointer.skillId}' step ${stepPointer.step} of ${stepPointer.total} ` +
          `— skip_step offered (procedure integrity)`,
        rawContent: summary,
        position: tools.length + providerSchemas.length + dynamicSchemas.length,
      });
    }

    // Merge schemas from all three sources, deduping by tool name.
    // Order: static .tool() registry FIRST (auto-attached read_skill /
    // list_skills land here when `.skills(registry)` is wired), then
    // external `.toolProvider()` output, then per-skill inject.tools.
    // First occurrence wins.
    //
    // Why dedupe matters: the host app wires `gatedTools(staticTools([listSkills,
    // readSkill]), policy.isAllowed)` AND calls `.skills(registry)` —
    // the framework auto-attaches its own `read_skill` from the skill
    // registry, AND the consumer's toolProvider emits one too. Without
    // dedupe both reach the LLM and Anthropic rejects the request:
    // "tools: Tool names must be unique."
    //
    // Since 9.92.0 the same pass records WHO won each name and who lost it
    // (`mergeWire`), because the record of the wire and the wire itself must
    // come from one loop: dispatch resolves against the winners, and the
    // report below is computed from the losers — never from a re-derivation.
    const candidates: readonly WireCandidate[] = [
      ...staticSkillCandidates(tools, toolClaimants, resolvedHidden),
      ...providerCandidates,
      ...dynamicCandidates,
      ...stepSchemas.map((schema) => ({
        schema,
        party: FRAMEWORK_PARTY,
        ...(frameworkSkipStep !== undefined && { tool: frameworkSkipStep }),
      })),
    ];
    const { merged, winners, losers, winningTools, putForward } = mergeWire(candidates);
    const collisions = wireCollisions(putForward, losers, toolClaimants, resolvedHidden);

    // ── THE COMMIT — everything after the merge, as one closure ─────────
    // `served` is the list that goes on the record: the merged list itself
    // (every agent without `.toolChoice({ serve: { top } })`), or the
    // classifier's top-N plus the doors (9.105.0). The unarmed path calls it
    // synchronously with `merged`, so every write below lands in the order
    // it always did; the armed path awaits the pick first and then calls it
    // with what the pick decided. `servedInjections` is the slot record of
    // the SAME list — one `InjectionRecord` per tool actually served.
    const commitWire = (
      served: readonly LLMToolSchema[],
      servedInjections: readonly InjectionRecord[],
      narrowedTo: ReadonlySet<string> | undefined,
      rules: RulesOnWire | undefined,
      omitted?: readonly string[],
    ): void => {
      setEventSource(scope, INJECTION_KEYS.TOOLS, servedInjections);
      // THE ONE DECORATION SITE (9.101.0). With `.findings()` armed, every
      // schema on the committed list gains the reserved optional `_findings`
      // property here — after the merge, so `sameContract` paired UNDECORATED
      // candidates and an always-visible skill tool still pairs with itself;
      // before the commit, so what the mount maps to `dynamicToolSchemas`, what
      // `callLLM · registeredToolSchemas` reads, what `servedView` rebuilds and
      // what `receipt.tools.schemaHashes` hashes are the SAME bytes by
      // construction (no new served gap). A rebuilt copy per schema — never an
      // edit of a registry reference `mcpServe` serves and `validateToolArgs`
      // judges. `merged` itself stays undecorated for the names-only reads
      // below. Unarmed: the merged list, byte for byte.
      //
      // Result IDs no longer change tool contracts. The late DATA composer
      // alone reads the current offer; dispatch admission remains separate.
      // THE INPUTS LAYER'S RULES (honesty layer 2) decorate FIRST, from the
      // rules of the implementation that WINS each name — `served` itself,
      // by reference, when the layer is not armed or no served tool is ruled.
      // `rules` is loaded (below) exactly when the layer is armed. Under
      // declared sources an `ask` rule's sentence names `_findings.from` only
      // on a schema that will CARRY it: a tool whose author owns `_findings`
      // is left undecorated by both planters below (`ownsReservedArgument`,
      // the rule the dispatch peel asks), so it keeps the unarmed sentence —
      // a REGISTERED one is refused at build (`buildToolRegistry` ·
      // `assertReservedArgument`), so this is a ToolProvider's tool.
      const sourcesOf = (s: LLMToolSchema): typeof SOURCES_SERVED | undefined =>
        config.argumentSources === true && !ownsReservedArgument(s) ? SOURCES_SERVED : undefined;
      const ruled =
        rules !== undefined && config.inputsLayer === true
          ? rules.rulesOnWire(served, winningTools, sourcesOf)
          : served;
      // THE TIME LINE (step T6b) is composed HERE, from the tools really served, and served LATE —
      // `callLLM` appends it last to the request, never to history — because a sentence on a tool
      // description sits far from the decision it is about (the step-7b finding: a conclusion
      // served at the decision point is followed, raw facts early are not). Under the reader's arm
      // only, written EVERY composition — the line, or '' — stamped with the iteration that
      // composed it, so a slot that does not re-run (classic mode) never serves a stale line.
      // THE TIME LIMITS (step T8) join the same line, after the windows: what the calls that ran
      // READ against what they ASKED, the conclusion an answer states — composed from the record
      // by the one owner the limits block also asks, so the model and the person read one text.
      if ((config.timeWindows !== undefined || config.timeLimits === true) && rules !== undefined) {
        const windows =
          config.timeWindows === undefined || args.timeWindows === undefined
            ? undefined
            : rules.timeWindowsLine(
                ruled,
                winningTools,
                {
                  ...args.timeWindows,
                  ...(config.timeWindows.appZone !== undefined && {
                    appZone: config.timeWindows.appZone,
                  }),
                },
                sourcesOf,
              );
        const limits =
          config.timeLimits === true ? rules.timeLimitsLine(args.timeLimits) : undefined;
        // THE RUN CLOCK (G16) opens the line on every request under `.time()`: the model reads
        // the current date and time from the library, never from its training date.
        const clock =
          config.timeWindows !== undefined ? rules.clockSentence(args.timeClock) : undefined;
        // ONE line, opened ONCE with who says it (`agent/arguments/serve/clock.ts` · `timeLine`), never per half.
        const text = rules.timeLine([clock, windows, limits]) ?? '';
        if (config.timeWindows?.reader === true || text.length > 0) {
          scope.timeLine = { iteration, text };
        }
      }
      // Declared sources (honesty layer 2): `_findings.from` on a RULED tool only —
      // inside the ledger's decoration under `.findings()`, or as the reserved
      // argument's only property without it (`withSourcesArgument`).
      scope.toolSchemas = sourceSchemasOnWire(
        ruled,
        winningTools,
        config.findings === true,
        config.argumentSources === true,
        withFindingsArgument,
        withSourcesArgument,
      );
      if (servedTools !== undefined) {
        commitServedTools(servedTools, {
          iteration,
          narrowedTo,
          collisions,
          withheldSkillIds,
          omitted,
          winners,
          winningTools,
          claimants: toolClaimants,
          hiddenSkillIds: resolvedHidden,
          discovered:
            toolProvider && providerToolCache?.resolved
              ? providerToolCache.selectionOmissions
              : undefined,
        });
      }
      // ── Compose-seam integrity backstop (9.60.0) ──────────────────────
      // Every list the merge reads is park-filtered (see the provider loop above).
      // The backstop stays as the check that the MERGED wire agrees with the
      // park: the final list is compared against every parked map's owned names.
      // One finding per defect (identity dedup via a scope-held seen list), filed
      // as a typed event; the composition itself is never altered.
      if (config.mountedMaps !== undefined && parkHoldOut !== undefined) {
        const { findings, compared } = composeViolationsOf(
          config.mountedMaps,
          parkHoldOut,
          { names: served.map((t) => t.name), provenance: 'tools slot (merged wire list)' },
          iteration,
        );
        // The one rail (`agent/integrityFindings.ts`): the seen-list identity,
        // the event and the held row all come from the same compose-seam
        // finding, so a defect is filed once per run under one id.
        fileIntegrityFindings(scope, findings, iteration, runtime?.integrityLedger);
        // The disposition (9.60.0): a pass with no parked map had nothing this
        // check could violate — stated as not-applicable, never as silence.
        const fired = findings.length > 0;
        runtime?.integrityLedger?.current?.note(
          'invariant-violation',
          'compose',
          !compared ? 'not-applicable' : fired ? 'checked-fail' : 'checked-pass',
          fired ? Date.now() : undefined,
        );
      } else if (config.mountedMaps !== undefined) {
        // Maps mounted, nothing parked this pass: the registered check had no
        // applicable work — stated, so the liveness theorem never mistakes a
        // run that simply never parked for a dead checker.
        runtime?.integrityLedger?.current?.note('invariant-violation', 'compose', 'not-applicable');
      }
      reportShadowedTools(scope, iteration, collisions, warnedShadow);
      const composition = composeSlot(
        'tools',
        iteration,
        servedInjections,
        budgetCap,
        toolProvider ? 'registry+provider+injections' : 'registry+injections',
      );
      setEventSource(scope, COMPOSITION_KEYS.SLOT_COMPOSED, composition);

      // Overflow is LOUD. Nothing here truncates — the full tool definitions
      // always reach the LLM — so an over-budget slot is otherwise invisible
      // (headroomChars clamps to 0, droppedCount stays 0). Write a FRESH
      // single-record array: ContextRecorder re-dispatches every record in
      // the written value on every write, so appending would re-fire prior
      // iterations.
      const pressure = slotOverflow(composition);
      if (pressure) {
        setEventSource(scope, COMPOSITION_KEYS.BUDGET_PRESSURE, [pressure]);
        if (!warnedOverflow) {
          warnedOverflow = true;
          console.warn(
            formatOverflowWarning({
              pressure,
              itemCount: servedInjections.length,
              itemNoun: 'tool definition',
              contentNoun: 'definitions',
              remedy: 'Raise contextBudget.tools on the agent, or trim tool descriptions.',
            }),
          );
        }
      }
    };

    const loadingRules = loadWireRules(config, args);
    if (toolChoice === undefined) {
      if (loadingRules === undefined) {
        commitWire(merged, injections, undefined, undefined);
        return;
      }
      return loadingRules.then((rules) => commitWire(merged, injections, undefined, rules));
    }
    // ── TOOL CHOICE BY CLASSIFIER (9.105.0) — the armed tail ──────────────
    // The pick is awaited HERE, after the merge and before the commit, so the
    // row records the offer the classifier read and the list that was really
    // served, and the narrowed list — when there is one — is what the mount
    // maps to `dynamicToolSchemas`. The whole tail (`toolChoice/compose.ts`)
    // is loaded through `import()`: the optional-family law of docs-next's
    // site budget (`toolCalls/evidence/judgeLanded.ts · judgeLanded`). The rows arrive as the
    // frozen mount arg `priorToolChoices`; the writer is handed them
    // explicitly and the mount's outputMapper carries the fresh list back.
    return import('../../agent/toolChoice/compose.js').then(({ composeToolChoice }) =>
      composeToolChoice({
        scope: scope as unknown as Parameters<typeof composeToolChoice>[0]['scope'],
        classifier: toolChoice.classifier,
        ...(toolChoice.top !== undefined && { top: toolChoice.top }),
        ...(toolChoice.alwaysServe !== undefined && { alwaysServe: toolChoice.alwaysServe }),
        iteration,
        merged,
        injections,
        injectionNames,
        userMessage: args.userMessage ?? '',
        ...(args.currentSkillId !== undefined && { currentSkillId: args.currentSkillId }),
        prior: args.priorToolChoices ?? [],
        wrapUpAsked: args.wrapUpAsked === true,
        toolsOff: args.toolsOffAfterRevision === true,
      }).then(({ served, servedInjections, narrowedTo, omitted }) =>
        loadingRules === undefined
          ? commitWire(served, servedInjections, narrowedTo, undefined, omitted)
          : loadingRules.then((rules) =>
              commitWire(served, servedInjections, narrowedTo, rules, omitted),
            ),
      ),
    );
  };
  return composeStage;
}
