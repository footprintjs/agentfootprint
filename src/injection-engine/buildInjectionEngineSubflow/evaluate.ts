import type { TypedScope } from 'footprintjs';
import { iterationsRemainingOf } from '../../lib/iterationBudget.js';
import { advanceEngagement } from '../../maps/engagement/lease.js';
import { parkCard, PARK_CARD_ID } from '../../maps/engagement/parkCard.js';
import type { EngagementPlan } from '../../maps/engagement/types.js';
import { typedEmit } from '../../recorders/core/typedEmit.js';
import { evaluationCatalog } from '../evaluationCatalog.js';
import { evaluateInjections } from '../evaluator.js';
import { guardEvidence } from '../guardEvidence/index.js';
import { activeLeaseIds, pruneLeases, tenantOf } from '../leases.js';
import { routingEntriesOf } from '../routingEntries.js';
import { menuOutstanding } from '../routingPolicy.js';
import type { CursorMove } from '../skillGraph.js';
import { pointerOf, rekeyStepPointer, type StepPlanFor } from '../skillSteps.js';
import {
  isHiddenSkill,
  projectActiveInjection,
  toolResultsOf,
  type Injection,
  type InjectionContext,
} from '../types.js';
import type { EvaluateInScope, InjectionEngineArgs, InjectionEngineState } from './types.js';

export function makeEvaluateStage(
  injections: readonly Injection[],
  nextSkill?: (ctx: InjectionContext) => string | undefined,
  explainNextSkill?: (ctx: InjectionContext) => CursorMove,
  supersededEntries?: (ctx: InjectionContext) => readonly string[],
  stepPlanFor?: StepPlanFor,
  reachableSkills?: (currentSkillId?: string) => readonly string[],
  engagementPlan?: EngagementPlan,
  /** Gather published `hiddenSkillIds` this pass. Read only then, so an agent
   *  without per-role visibility records exactly the reads it always did. */
  readsHidden = false,
  evaluate?: EvaluateInScope,
) {
  return (scope: TypedScope<InjectionEngineState>): void => {
    const args = scope.$getArgs<InjectionEngineArgs>();

    // The accepted transition proposal (9.19.0), VALID only on the iteration
    // after its grant — one-shot by data, the same one-shot-ness the pick
    // gets from being rewritten, with zero clearing writes (an agent whose
    // tools never propose keeps its exact committed keys).
    const iteration = args.iteration ?? 1;
    const proposal =
      args.pendingToolTransition !== undefined &&
      args.pendingToolTransition.iteration + 1 === iteration
        ? args.pendingToolTransition
        : undefined;
    const hidden = readsHidden
      ? (scope.$getValue('hiddenSkillIds') as readonly string[] | undefined)
      : undefined;

    const baseCtx: InjectionContext = {
      iteration,
      // The action budget, as ONE fact with two spellings (9.57.0). Written
      // together so the pairing invariant — both or neither — is a property
      // of this object literal rather than a rule somebody has to remember.
      ...(args.maxIterations !== undefined && {
        maxIterations: args.maxIterations,
        iterationsRemaining: iterationsRemainingOf(args.maxIterations, iteration),
      }),
      userMessage: args.userMessage ?? '',
      history: args.history ?? [],
      ...(args.lastToolResult && { lastToolResult: args.lastToolResult }),
      ...(args.toolResults && { toolResults: args.toolResults }),
      activatedInjectionIds: args.activatedInjectionIds ?? [],
      ...(args.currentSkillId !== undefined && { currentSkillId: args.currentSkillId }),
      ...(args.pendingSkillPick !== undefined && { pendingSkillPick: args.pendingSkillPick }),
      ...(proposal !== undefined && {
        pendingToolTransition: { targetSkillId: proposal.targetSkillId },
      }),
      ...(args.entryScores !== undefined && { entryScores: args.entryScores }),
      ...(args.entryScorer !== undefined && { entryScorer: args.entryScorer }),
      ...(args.turnRoute !== undefined && { turnRoute: args.turnRoute }),
      // Role visibility for this pass, resolved by Gather — read by the cursor
      // resolver and the evaluator alike, so neither can activate a hidden skill.
      ...(hidden !== undefined && hidden.length > 0 && { hiddenSkillIds: hidden }),
    };

    // KEYSTONE cursor advance — derive the next cursor from the SAME ctx the
    // route triggers gate on (`nextSkill(ctx) === id`), so the active set and the
    // stored cursor can never disagree. Written to a DISTINCT output key
    // (`nextSkillCursor`) because `currentSkillId` arrives as a readonly INPUT
    // here; the mount's outputMapper maps it onto the parent's mutable
    // `currentSkillId` for the next iteration. Skill-graph agents only.
    // ONE consultation of the graph per iteration: when the graph can explain
    // itself (8.5.0) the cursor comes out of `.to`, so asking for the cause costs
    // nothing extra and cannot answer a different destination than the routing did.
    const move = explainNextSkill ? explainNextSkill(baseCtx) : undefined;
    const routes = explainNextSkill !== undefined || nextSkill !== undefined;
    const cursor = move ? move.to : nextSkill ? nextSkill(baseCtx) : undefined;
    if (routes) {
      scope.$setValue('nextSkillCursor', cursor);
    }

    // ── The step pointer's TENURE RE-KEY (9.18.0) ─────────────────────
    // Same discipline as the cursor, one line down from it: `stepPointer`
    // arrives as a readonly INPUT, so the fresh value goes out under a
    // DISTINCT key (`nextStepPointer` — the currentSkillId/nextSkillCursor
    // alias, NOT the turn-constant turnRoute pattern) and the mount mappers
    // carry it back onto the parent. The tenant is the ADVANCED cursor on
    // graph agents, else the tail of `activatedInjectionIds` (the shipped
    // `activeSkillId` notion). Written on EVERY iteration the feature is on
    // (the `if (routes)` precedent) so a downstream reader never sees a
    // stale pointer; gated on `stepPlanFor` so agents without steps commit
    // exactly the keys they always did.
    //
    // Computed BEFORE `evaluateInjections`, and the FRESH pointer goes into
    // the ctx the triggers read — else `defineStepsHint`'s trigger would
    // judge the stale pointer and the hint would miss the tenure's first
    // iteration while the banner (tools slot, fresh value) was present.
    let ctx = baseCtx;
    if (stepPlanFor) {
      const activated = args.activatedInjectionIds ?? [];
      const tenant = routes ? cursor : activated[activated.length - 1];
      const fresh = rekeyStepPointer({ prior: args.stepPointer, tenant, stepPlanFor });
      scope.$setValue('nextStepPointer', fresh);
      const freshPointer = pointerOf(fresh);
      ctx = { ...baseCtx, ...(freshPointer !== undefined && { stepPointer: freshPointer }) };
    }

    // ── Instruction leases (9.19.0) — the `require-instruction` push ───
    // Validity is COMPUTED per pass against the ADVANCED tenure (a lease
    // dies the same pass its tenure ends): `'next-call'` serves exactly the
    // pass after its grant; `'until-skill-exit'` serves while the granting
    // tenant still holds. The served ids ride the ctx the evaluator reads,
    // which admits them into the active set beside their own triggers.
    // Zero-cost gate: no granted lease anywhere → not one line here runs.
    if (args.instructionLeases !== undefined) {
      const leaseTenant = tenantOf(routes ? cursor : undefined, args.activatedInjectionIds);
      if (args.instructionLeases.length > 0) {
        const leaseIds = activeLeaseIds(args.instructionLeases, ctx.iteration, leaseTenant);
        if (leaseIds.length > 0) {
          ctx = { ...ctx, leaseActiveIds: leaseIds };
        }
      }
      // The TENURE SWEEP — what makes lease death PERMANENT. `skillId ===
      // tenant` alone cannot tell "held the tenure all along" from
      // "re-entered the granting skill later" (a cyclic graph makes both
      // real), so the pass that sees a tenure end removes its dead leases
      // from the record — computed AFTER `activeLeaseIds` (this pass's
      // serving is untouched; the swept array feeds only future passes).
      // Same alias round trip as the cursor: `instructionLeases` is a
      // readonly boundary INPUT here, so the survivors go out under
      // `nextInstructionLeases` and the mount mappers carry them back onto
      // the parent key. Written on EVERY pass the key exists — even as [] —
      // so no boundary ever re-delivers a stale, pre-sweep array.
      scope.$setValue(
        'nextInstructionLeases',
        pruneLeases(args.instructionLeases, ctx.iteration, leaseTenant),
      );
    }

    // A parallel batch whose results matched edges to DIFFERENT targets
    // (9.16.0). The resolver already decided the hop — first match in call
    // order won — and reported the suppression on the move; here it goes on
    // the record as its own typed event, stamped the iteration it happened.
    // Silent-drop was the pre-9.16.0 behavior this replaces: earlier calls of
    // a batch simply never routed. POJO copies, because event payloads must
    // be detached plain data.
    if (move?.conflict) {
      typedEmit(scope, 'agentfootprint.skill.route_conflict', {
        iteration: ctx.iteration,
        ...(ctx.currentSkillId !== undefined && { fromSkillId: ctx.currentSkillId }),
        winner: { ...move.conflict.winner },
        losers: move.conflict.losers.map((l) => ({ ...l })),
      });
    }

    // ── Map engagement (9.58.0) — the mount kernel's one pass ──────────
    // Advanced with the SAME facts the triggers gate on, BEFORE the
    // evaluator runs, so a re-engagement earned this pass serves this pass
    // and a park suppresses this pass — the record and the wire can never
    // disagree. The state rides the boundary as a readonly INPUT
    // (`mapEngagement`) and leaves under the DISTINCT key
    // `nextMapEngagement` (the cursor/lease alias discipline). The cursor
    // itself is untouched by every branch of this block: engagement is the
    // kernel's axis, position is the map's.
    let parkCardText: string | undefined;
    if (engagementPlan !== undefined) {
      const advance = advanceEngagement(engagementPlan, args.mapEngagement, {
        iteration: ctx.iteration,
        ...(cursor !== undefined && { currentNode: cursor }),
        ...(move?.by !== undefined && { moveBy: move.by }),
        ...(move?.witness?.text !== undefined && { witness: move.witness.text }),
        toolResults: toolResultsOf(ctx),
        ...(ctx.pendingSkillPick !== undefined && { pendingSkillPick: ctx.pendingSkillPick }),
        // PER-PASS picks (9.59.0), not the turn-cumulative activation list.
        acceptedSkillPicks: args.acceptedSkillPicks ?? [],
        // The idle test's SERVED clause (9.59.0) — what the engine actually
        // put on the wire last pass, carried under the kernel's own key.
        servedLastPass: args.servedInjectionIds ?? [],
      });
      // Written on EVERY pass the feature is on (the `if (routes)` precedent)
      // so a boundary never re-delivers stale engagement state.
      scope.$setValue('nextMapEngagement', advance.next);
      for (const change of advance.changes) {
        if (change.kind === 'engaged') {
          typedEmit(scope, 'agentfootprint.map.engaged', {
            mapId: change.mapId,
            iteration: change.iteration,
            by: change.by,
            ...(change.witness !== undefined && { witness: change.witness }),
            ...(change.reengaged === true && { reengaged: true as const }),
            // A guess that real evidence confirmed, and the cause it was
            // FOUNDED on — so a reader of the record sees both halves of the
            // story instead of a `by` that silently rewrote itself (9.59.0).
            ...(change.upgraded === true && { upgraded: true as const }),
            // The cursor moved to a different member: eligibility was
            // re-derived from THIS member's evidence, not inherited.
            ...(change.tenantChanged === true && { tenantChanged: true as const }),
            ...(change.at !== undefined && { at: change.at }),
            ...(change.foundedBy !== undefined && { foundedBy: change.foundedBy }),
          });
        } else {
          typedEmit(scope, 'agentfootprint.map.parked', {
            mapId: change.mapId,
            iteration: change.iteration,
            by: change.by,
            idleCalls: change.idleCalls,
            ...(change.witness !== undefined && { witness: change.witness }),
          });
        }
      }
      // ── The MODEL-VISIBLE surface (9.59.0) ──────────────────────────
      // Everything above lands on the RECORD, which the model never reads.
      // The card is the one thing it does read: cursor and engagement shown
      // as SEPARATE fields, the reason, and the way back named as a concrete
      // call. Built from the state that was just advanced, so the card and
      // the suppression are two views of one decision.
      // Filtered by the role: the card never names a member skill this caller may not read.
      parkCardText = parkCard(engagementPlan, advance.next, (id) => !isHiddenSkill(ctx, id));
      // Tools come off the wire on the ENGAGEMENT axis, independently of
      // `scopeTools` — see `EngagementAdvance.parkedToolNames`.
      scope.$setValue('parkedToolNames', advance.parkedToolNames);
      if (advance.parkedInjectionIds.length > 0) {
        ctx = { ...ctx, parkedIds: advance.parkedInjectionIds };
      }
    }

    const evaluation = evaluate
      ? evaluate(scope, injections, ctx, hidden)
      : evaluateInjections(injections, ctx);

    // The suppression the cursor law performs (8.15.0). Asked ONCE, on the same ctx
    // the triggers gated on, so the reported suppression and the active set are two
    // views of one evaluation and cannot disagree.
    const supersededIds = supersededEntries ? [...supersededEntries(ctx)] : [];

    // The told-the-truth check. `read_skill` answered "Skill 'X' activated for the
    // next iteration" and the gate accepted the pick — so X must be in THIS pass's
    // active set. It normally is (the pick moved the cursor). The one case where it
    // isn't: a declared edge fired the same turn and won the cursor (`D1 > D2` —
    // the model emitted a domain tool AND read_skill in one message, and the domain
    // tool's result matched a route). Rather than let a promise quietly go unmet,
    // say so on the record. Checked against the REAL active set, not against which
    // clause won — the question is "did the promised skill load?", and only the
    // active set answers it.
    //
    // 8.15.0 widened WHEN that answer is "no", without changing the question. A
    // superseded pick onto a rules-form entry used to slip through: the pick lost the
    // cursor, but the entry's own rule kept it active anyway, so the promise looked
    // kept by accident. Conditional entries are cursor-gated now, so the same hop
    // reports itself. `supersededIds` below is a DIFFERENT fact — a continuous
    // suppression, nobody's broken promise — and deliberately does not come out here.
    const pick = ctx.pendingSkillPick;
    if (pick !== undefined && !evaluation.active.some((inj) => inj.id === pick)) {
      typedEmit(scope, 'agentfootprint.skill.reroute_superseded', {
        volunteeredId: pick,
        ...(cursor !== undefined && { wonId: cursor }),
        ...(ctx.currentSkillId !== undefined && { fromSkillId: ctx.currentSkillId }),
        iteration: ctx.iteration,
      });
    }

    // The same told-the-truth check for an ACCEPTED transition proposal
    // (9.19.0): the effect was accepted (`tools.effect { outcome:
    // 'accepted' }` is on the record) but a declared edge fired on the same
    // batch and won the cursor (D1 outranks the proposal exactly as it
    // outranks a pick). Said out loud rather than left as a promise that
    // quietly went unmet.
    if (proposal !== undefined && cursor !== proposal.targetSkillId) {
      typedEmit(scope, 'agentfootprint.skill.reroute_superseded', {
        volunteeredId: proposal.targetSkillId,
        ...(cursor !== undefined && { wonId: cursor }),
        ...(ctx.currentSkillId !== undefined && { fromSkillId: ctx.currentSkillId }),
        iteration: ctx.iteration,
        source: 'tool-proposal',
      });
    }

    // activeInjections — the REAL output the slot subflows read. POJO
    // projections (no trigger functions, no Tool execute functions) so they
    // survive footprintjs's transactional scope buffer (which clones on
    // write). Tool schemas are preserved + tagged by injectionId so the
    // Agent's closure-held registry can look up the executable.
    // The ctx goes in (9.57.0): this is the one moment the context and the
    // content are both in scope, so a templated instruction is rendered here
    // and every reader downstream sees the same plain text it always saw.
    const activePOJOs = evaluation.active.map((inj) => projectActiveInjection(inj, ctx));
    // The park card rides as its own row — a reserved id, so it is one
    // identifiable line on the record (composition, budget, the context
    // ledger) instead of an anonymous string glued onto somebody's fragment.
    // Appended LAST: it is a framework aside about the map, and it should
    // read after the content it is commenting on.
    if (parkCardText !== undefined) {
      activePOJOs.push({
        id: PARK_CARD_ID,
        flavor: 'steering',
        description: 'the mount kernel telling the model which maps are parked, and the way back',
        inject: { systemPrompt: parkCardText },
      } as (typeof activePOJOs)[number]);
    }
    scope.$setValue('activeInjections', activePOJOs);
    // The kernel's SERVED carrier (9.59.0) — this pass's answer, read as the
    // previous pass's on the next one. Written on EVERY pass the kernel is
    // mounted (even as []), so a boundary never re-delivers a stale set.
    if (engagementPlan !== undefined) {
      scope.$setValue(
        'nextServedInjectionIds',
        activePOJOs.map((i) => i.id),
      );
    }

    const routing = routingEntriesOf(evaluation.active);
    // Structural copy (the events layer stays decoupled from `CursorMove`), and a
    // POJO so it survives the emit channel's clone.
    //
    // SG-C decoration: on the iteration a MODEL PICK resolves an outstanding
    // turn-start menu, the move carries the menu it resolved (`offered`) — and
    // `declinedOffer: true` when the accepted pick was reachable but NOT on it.
    // Under 'assist' the model's divergence from the menu is DATA, not a
    // refusal; without this stamp the record could not tell an on-menu pick
    // from an off-menu one. `menuOutstanding` is the same one implementation
    // the envelope and the 'guard' gate use, judged on the PRE-advance cursor
    // (this very move is what closes the menu).
    const resolvedMenu =
      move?.by === 'model-pick' &&
      move.to !== undefined &&
      menuOutstanding(ctx.turnRoute, ctx.currentSkillId)
        ? {
            offered: [...ctx.turnRoute!.offered!],
            ...(ctx.turnRoute!.offered!.includes(move.to) ? {} : { declinedOffer: true as const }),
          }
        : undefined;
    // The gate's admissible set from the LANDED cursor (9.50.0) — asked once,
    // beside the one resolver consultation, so the recorded set and this
    // iteration's read_skill offer/refusals come from the same answer. A POJO
    // copy (event payloads are detached plain data); `[]` is a fact (a dead
    // end), absence means the graph could not say.
    const reachable =
      move !== undefined && reachableSkills ? [...reachableSkills(cursor)] : undefined;
    const cursorMove = move
      ? {
          ...(move.from !== undefined && { from: move.from }),
          ...(move.to !== undefined && { to: move.to }),
          by: move.by,
          ...(reachable !== undefined && { reachable }),
          // Tier-1 DATA-matcher evidence (9.28.0) — what the message said that
          // routed this hop. Copied field-by-field: the event payload is a
          // structural shape, never the engine's own object.
          ...(move.witness !== undefined && {
            witness: {
              text: move.witness.text,
              ...(move.witness.keyword !== undefined && { keyword: move.witness.keyword }),
            },
          }),
          ...guardEvidence(scope, move, baseCtx.toolResults),
          ...resolvedMenu,
        }
      : undefined;

    // Aggregate evaluation metadata is pure OBSERVABILITY — no flow stage
    // reads it — so it goes out the EMIT channel where a recorder/Lens can
    // observe "what was considered, what won, what was skipped and why".
    typedEmit(scope, 'agentfootprint.context.evaluated', {
      iteration: ctx.iteration,
      ...evaluationCatalog(injections, evaluation, hidden),
      // Routing PROVENANCE for active skill-graph injections — the decision path
      // / edge that reached each. Undefined when none came from a skillGraph().
      //
      // NOTE the difference from `cursorMove` below, which is the whole reason the
      // latter exists: `routing[]` is BUILD-TIME provenance ("how is this skill
      // reachable at all"), stamped once by the compiler. It answers per SKILL, not
      // per HOP. Reading it as the cause of this turn's move is what made a model
      // pick get recorded under a declared edge's label.
      ...(routing && { routing }),
      // How the CURSOR actually moved this iteration, straight from the clause that
      // won inside the resolver (8.5.0). Skill-graph agents only; absent for a graph
      // built before `explainNextSkill` existed.
      ...(cursorMove && { cursorMove }),
      // Entries whose own `when` matched and which the cursor law kept OFF the wire
      // (8.15.0). A conditional entry is active exactly while the cursor is on it,
      // and a suppression the run cannot name is a silent drop. Omitted when nothing
      // was suppressed, so the common iteration is byte-identical to 8.14.0.
      ...(supersededIds.length > 0 && { supersededIds }),
    });
  };
}
