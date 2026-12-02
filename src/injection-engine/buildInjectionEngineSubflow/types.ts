import type { EngagementPlan, MapEngagement } from '../../maps/engagement/types.js';
import type { InstructionLease, PendingToolTransition } from '../leases.js';
import type { TurnRoute } from '../routingPolicy.js';
import type { CursorMove } from '../skillGraph.js';
import type { StepPlanFor, StepPointerCarrier } from '../skillSteps.js';
import type {
  ActiveInjection,
  Injection,
  InjectionContext,
  InjectionEvaluation,
} from '../types.js';

export interface InjectionEngineConfig {
  /**
   * The Injection list. Frozen at build time. To change at runtime,
   * rebuild the agent / chart — the primitive is intentionally
   * declarative.
   */
  readonly injections: readonly Injection[];
  /**
   * The skill-graph CURSOR resolver (`graph.nextSkill`), present only when the
   * agent was built with `.skillGraph()`. The Evaluate stage advances the cursor
   * with the SAME `ctx` the triggers gate on, so trigger ↔ cursor never diverge
   * (the keystone). Absent → `currentSkillId` is never written (no graph routing).
   */
  readonly nextSkill?: (ctx: InjectionContext) => string | undefined;
  /**
   * The same resolver, reporting the clause that WON (`graph.explainNextSkill`,
   * 8.5.0). Preferred over `nextSkill` when present — the stage takes the cursor
   * from `.to`, so the graph is still consulted exactly once per iteration, and
   * stamps the cause on `context.evaluated` as `cursorMove`.
   *
   * Optional for forward-compat with graphs built before it existed; without it
   * the stage falls back to `nextSkill` and emits no `cursorMove` (an observer
   * then sees exactly what it saw in 8.4.0).
   */
  readonly explainNextSkill?: (ctx: InjectionContext) => CursorMove;
  /**
   * The graph's suppression reporter (`graph.supersededEntries`, 8.15.0) — the
   * conditional entries whose own `when` matched this iteration while the cursor was
   * elsewhere, so the cursor law kept them off the wire. Stamped on
   * `context.evaluated` as `supersededIds`.
   *
   * Optional for forward-compat with graphs built before it existed; absent → the
   * field is omitted and an observer sees exactly what it saw in 8.14.0.
   */
  readonly supersededEntries?: (ctx: InjectionContext) => readonly string[];
  /**
   * The gate's admissible set, for the record (9.50.0) — given the cursor a
   * move landed on, the skill ids the `read_skill` gate will admit this
   * iteration (declared hops out of that cursor plus the open skills). The
   * Agent composes it from the SAME two resolvers the `read_skill` offer and
   * the refusal messages use, so the recorded set can never drift from the
   * verdicts. Stamped on `context.evaluated.cursorMove` as `reachable`.
   *
   * Optional for forward-compat with graphs built before `reachableSkills`
   * existed; absent → the field is omitted and an observer sees exactly what
   * it saw in 9.49.0.
   */
  readonly reachableSkills?: (currentSkillId?: string) => readonly string[];
  /**
   * The frozen step plans, keyed by skill id (9.18.0) — present only when
   * ≥1 registered skill declares `steps`. The Evaluate stage owns the
   * pointer's TENURE RE-KEY with it, at the same stage the cursor truth
   * lives: tenant changed → fresh pointer (or cleared, when the new tenant
   * has no steps); unchanged → pass-through. Absent → no pointer key is
   * ever written (zero-cost-when-unused).
   */
  readonly stepPlanFor?: StepPlanFor;
  /**
   * The mount kernel's plan (9.58.0) — present only when the agent was built
   * with `.maps()`. The Evaluate stage advances every mounted map's
   * engagement with the SAME ctx the triggers gate on, and hands the parked
   * maps' member ids to the evaluator as the one framework-tier suppression
   * (`ctx.parkedIds`, the `leaseActiveIds` admission's mirror). Absent →
   * nothing here runs and the evaluation is byte-identical.
   */
  readonly engagement?: EngagementPlan;
  /**
   * Which skills the caller's ROLE may not see (`skill_read`), asked once per
   * iteration — present only when the agent's permission checker governs
   * `skill_read`. The Gather stage resolves it FIRST, before anything on
   * this pass decides, and publishes it as `hiddenSkillIds`: the Evaluate
   * stage hands it to the cursor resolver and the evaluator
   * (`ctx.hiddenSkillIds`, read through `isHiddenSkill`), and the mount
   * carries it to the parent for every model-facing composer after it.
   * Absent → nothing is resolved and the evaluation is byte-identical.
   */
  readonly hiddenSkillIds?: (scope: object) => Promise<readonly string[]> | readonly string[];
}

// ── Route / Delta shapes (visible stage state; no new event contract) ────

/** One routed entry per (active injection × slot it contributes to). */
export interface RoutedInjection {
  readonly id: string;
  readonly source: ActiveInjection['flavor'];
  readonly reason: string;
}

/** Active injections partitioned by the slot they contribute to. */
export interface ActiveBySlot {
  readonly systemPrompt: readonly RoutedInjection[];
  readonly messages: readonly RoutedInjection[];
  readonly tools: readonly RoutedInjection[];
}

/** Per-slot change since last turn. */
export interface SlotDeltaEntry {
  readonly added: readonly string[];
  readonly removed: readonly string[];
  readonly kept: readonly string[];
}

/** Per-slot delta across the whole context. */
export interface SlotDelta {
  readonly systemPrompt: SlotDeltaEntry;
  readonly messages: SlotDeltaEntry;
  readonly tools: SlotDeltaEntry;
}

/** Empty buckets — turn-1 prior, and the safe default for the mappers. */
export const EMPTY_ACTIVE_BY_SLOT: ActiveBySlot = {
  systemPrompt: [],
  messages: [],
  tools: [],
};

export interface InjectionEngineState {
  [k: string]: unknown;
}

/** Subflow input (boundary inputMapper) shape, shared by all four stages. */
export interface InjectionEngineArgs {
  iteration?: number;
  /** The turn's action budget (9.57.0), threaded by the mount exactly as the
   *  cache mount threads it. Absent = the engine was driven without one, and
   *  then neither budget fact reaches the ctx. */
  maxIterations?: number;
  userMessage?: string;
  history?: InjectionContext['history'];
  lastToolResult?: InjectionContext['lastToolResult'];
  /** The previous iteration's WHOLE tool batch, in call order (9.16.0) —
   *  `lastToolResult` is its last entry. Carried by the mount mappers so
   *  `on-tool-return` triggers and route edges see every call, not only the
   *  last one of a parallel batch. */
  toolResults?: InjectionContext['toolResults'];
  activatedInjectionIds?: readonly string[];
  /** Last turn's per-slot active set, carried by the mount mappers. */
  priorActiveByslot?: ActiveBySlot;
  /** The skill-graph cursor as of the previous iteration (the `from`-gate the
   *  route triggers compare against). Carried by the mount mappers; undefined
   *  on cold start and for non-skillGraph agents. */
  currentSkillId?: string;
  /** The `read_skill` pick the gate accepted last iteration (one-shot). Moves the
   *  cursor unless a declared edge fired first. Carried by the mount mappers. */
  pendingSkillPick?: string;
  /** The relevance entry ranking (from an entry scorer) — read by defineRelevanceHint. */
  entryScores?: InjectionContext['entryScores'];
  /** Name of the entry scorer that produced `entryScores`. */
  entryScorer?: InjectionContext['entryScorer'];
  /** The turn-start routing verdict (SG-C) — written once per turn by the
   *  RouteTurn stage, carried by the mount mappers. The resolver consumes
   *  `to` on iteration 1; the menu hint reads `offered`. Absent on graphs
   *  without the cascade. */
  turnRoute?: TurnRoute;
  /** The step pointer as of the PREVIOUS iteration (9.18.0) — a readonly
   *  input here (the currentSkillId/nextSkillCursor alias discipline: an
   *  inputMapper key cannot be written inside the subflow). Evaluate
   *  re-keys it against this iteration's tenant and writes the fresh value
   *  under `nextStepPointer`; the mount mappers carry the alias back onto
   *  the parent's `stepPointer`. Carried only for agents with stepped
   *  skills. */
  stepPointer?: StepPointerCarrier;
  /** The `propose-transition` tool effect the gate accepted (9.19.0) —
   *  written by the tool-calls stage, stamped with the granting iteration.
   *  Honored by Evaluate exactly once, on the FOLLOWING iteration (one-shot
   *  by data — nothing ever clears it). Present only when a tool proposed
   *  one; the mappers thread it value-conditionally. */
  pendingToolTransition?: PendingToolTransition;
  /** The granted `require-instruction` leases (9.19.0) — written by the
   *  tool-calls stage; validity is computed per pass (`activeLeaseIds`).
   *  A readonly INPUT here, so Evaluate's tenure sweep (which makes lease
   *  death permanent — no resurrection on cyclic re-entry) writes the
   *  survivors under the DISTINCT key `nextInstructionLeases`, and the
   *  mount mappers carry them back onto the parent (the
   *  currentSkillId/nextSkillCursor alias discipline). Present only after
   *  a tool granted one. */
  instructionLeases?: readonly InstructionLease[];
  /** The `read_skill` picks the gate accepted on the PREVIOUS pass — hops,
   *  open skills and re-engagements alike (9.59.0). PER-PASS: the tool-calls
   *  stage clears it at the top of every dispatching iteration, beside
   *  `pendingSkillPick`. The kernel's renewal feed reads THIS, not the
   *  turn-cumulative `activatedInjectionIds` — one accepted pick anywhere
   *  used to read as live explicit evidence for every remaining pass of the
   *  turn, which silently switched the kernel off. Threaded only for agents
   *  built with `.maps()`. */
  acceptedSkillPicks?: readonly string[];
  /**
   * The injection ids that actually reached the wire on the PREVIOUS pass
   * (9.59.0) — the idle test's SERVED clause, and a purpose-built carrier
   * rather than a reading of the Delta round-trip.
   *
   * It cannot come from `priorActiveByslot`: in the GROUPED chart the
   * sf-llm-call scope re-seeds each turn and `activeByslot` is never bubbled
   * to the outer scope, so that value is permanently empty there (its own
   * comment says so). Reading the served clause off it made the grouped
   * chart's kernel unable to park anything at all — the honest implementation
   * of one clause silently disabling the feature on one chart shape.
   *
   * So the kernel carries its own fact, under its own key, through the same
   * alias round trip as `mapEngagement` (out as `nextServedInjectionIds`).
   * Present only for agents built with `.maps()`.
   */
  servedInjectionIds?: readonly string[];
  /** The kernel's engagement state as of the PREVIOUS iteration (9.58.0) — a
   *  readonly boundary INPUT (the currentSkillId/nextSkillCursor alias
   *  discipline). Evaluate advances it and writes the fresh value under
   *  `nextMapEngagement`; the mount mappers carry the alias back onto the
   *  parent's `mapEngagement`. Present only on agents built with `.maps()`. */
  mapEngagement?: MapEngagement;
}

export type EvaluateInScope = (
  scope: object,
  injections: readonly Injection[],
  ctx: InjectionContext,
  hidden: readonly string[] | undefined,
) => InjectionEvaluation;
