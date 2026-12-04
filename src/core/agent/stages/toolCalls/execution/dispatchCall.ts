import { initialArgumentConstraintOf } from '../../../../../tools/initialArgumentConstraint.js';
import {
  admitConstraint,
  type PreparedInitialArgumentAdmission,
} from './initialArgumentAdmission.js';
import type { ToolArgs } from '../../../../../tools/runChain.js';
import { isLibrarySkillReader } from '../../../../../injection-engine/skillTools.js';
import { recordServedLimits } from '../../../honesty/libraryResultLimits.js';
import { callOccurrenceField } from '../../../../../lib/callOccurrence.js';
import type { ToolCallsHandlerDeps } from '../contracts/handlerDeps.js';
import { prepareCallState } from '../access/callState.js';
import { checkToolPermission } from '../access/toolPermission.js';
import { policyArgsOf } from '../../../innerCallPolicyArgs.js';
import { askDeclaredCapabilities, buildCapabilityQuestion } from '../access/capabilityQuestion.js';
import { askSkillRead } from '../access/skillReadQuestion.js';
import { isHiddenSkillRead } from '../../../skillContext/readSkillArguments.js';
import { prepareArgumentGate } from '../access/argumentGate.js';
import { admitMiddlewareCall } from '../access/middlewareAdmission.js';
import { changedArgKeys, shownArgsOf } from '../../../../toolShownArgs.js';
import { admitCheckInCall } from '../access/checkInAdmission.js';
import type { CallArtifactInputs, CallCredentialInput } from '../contracts/invocationInputs.js';
import { admitWantedArguments } from './wantedArguments.js';
import { admitToolCredential } from './credentialAdmission.js';
import { invokeInitialTool } from './initialInvocation.js';
import type { CallSkillRoute, CallDelivery } from '../contracts/callCells.js';
import { applyReadSkillRoute } from '../routing/readSkillRoute.js';
import { PRESENT_TOOL_NAME } from '../../../../../artifacts/present.js';
import { recordCallSettlement } from '../observation/callSettlement.js';
import { safeStringify } from '../../../validators.js';
import { landCallResult } from './deliveredResult.js';
import { judgeLanded } from '../evidence/judgeLanded.js';
import { activateLandedSkill } from '../routing/skillActivation.js';
import { haltLandedCall } from '../routing/policyHalt.js';
import { finalizeCallResult } from './finalizeCallResult.js';
import { nativeResultFinalizer } from '../../../resultRowsets/finalization.js';
import type { ToolCallOperations } from '../compose.js';
import type { DispatchCallRunner } from '../contracts/dispatchCall.js';

/** Execute one original serial-loop call using the native handler's scope and exact batch references. */
export function buildCallDispatch(
  deps: ToolCallsHandlerDeps,
  operations: ToolCallOperations,
): DispatchCallRunner {
  const dispatchCall: DispatchCallRunner = async (scope, tc, callIndex, batch) => {
    const {
      emitSecurity,
      resolved,
      tool,
      args,
      proposedProgram,
      viewOf,
      historyForCallbacks,
      startMs,
      findingsRefusal,
      invalidateViews,
    } = operations.beginDispatchCall(
      scope,
      tc,
      batch.iteration,
      batch.towers,
      callIndex,
      batch.toolCalls,
      batch.findingsRefusals,
      batch.frozenTurn,
      batch.callbackHistory,
      batch.frozenArgsAt,
      batch.inputs !== undefined,
    );
    const { outcome, resolution, runArgs, callArguments, execution } = prepareCallState(
      tc,
      findingsRefusal,
      batch.resolutions,
      batch.inputs,
      args,
    );
    execution.resultFinalizer = nativeResultFinalizer(
      scope,
      tool,
      {
        toolName: tc.name,
        toolCallId: tc.id,
        iteration: batch.iteration,
        ...callOccurrenceField(tc.callOccurrenceKey),
      },
      deps,
      operations.runFactsOf(scope)?.runId,
      resolved.party,
    );
    const permissionChecker = operations.permissionChecker;
    const checkPermission = (runArgs: ToolArgs, runIdentity = batch.runIdentity) =>
      permissionChecker === undefined
        ? undefined
        : checkToolPermission({
            historyForCallbacks,
            innerArgsOf: (inner) => policyArgsOf(scope, inner),
            iteration: batch.iteration,
            permissionChecker,
            tc,
            viewOf,
            runArgs,
            runIdentity,
            env: batch.env,
            emitSecurity,
            execution,
            outcome,
          });
    let argumentAdmission: PreparedInitialArgumentAdmission | undefined;
    try {
      const askCapability = buildCapabilityQuestion({
        permissionChecker: operations.permissionChecker,
        viewOf,
        historyForCallbacks,
        iteration: batch.iteration,
        runIdentity: batch.runIdentity,
        env: batch.env,
        emitSecurity,
        tc,
        callArguments,
        execution,
        outcome,
      });
      const permissionCurrent = async (permissionArgs = runArgs) => {
        if (!execution.denied && permissionChecker !== undefined)
          await checkPermission(permissionArgs);
        // ── Declared tool capabilities (9.11.0) — `askDeclaredCapabilities` ──
        if (!execution.denied && permissionChecker && tool?.capabilities) {
          await askDeclaredCapabilities(
            askCapability,
            permissionChecker,
            tool.capabilities,
            tc.name,
            execution,
            { args: permissionArgs },
          );
        }
        return !execution.denied;
      };
      if (permissionChecker) await permissionCurrent();
      const { argumentGate, consentGate, unmounted } = prepareArgumentGate(
        scope,
        { tc, tool, iteration: batch.iteration, execution, outcome },
        {
          unmountedRules: operations.unmountedRules,
          warnUnmountedToolPeriod: operations.warnUnmountedToolPeriod,
        },
      );
      const rulesRefusal = argumentGate.argsRejected
        ? undefined
        : resolution?.refused ?? (unmounted === undefined ? undefined : await unmounted);
      if (!execution.denied && rulesRefusal !== undefined) {
        argumentGate.argsRejected = true;
        outcome.error = true;
        outcome.result = rulesRefusal;
      }
      // ── The middleware chain ─────────────────────────────────────────
      // Walked only for a call the permission gate let through, so an
      // existing checker keeps deciding first and a denial there costs
      // nothing. A denial from the chain lands as the tool result, exactly
      // like every other refusal in this loop — the model reads it and
      // adapts. An `ask` commits partial state and pauses, on the same wire
      // the check-in gate uses. Never walked for a call whose arguments the
      // inputs layer refused (above).
      if (
        !execution.denied &&
        !argumentGate.argsRejected &&
        deps.toolMiddleware &&
        deps.toolMiddleware.length > 0
      ) {
        const pause = await admitMiddlewareCall(scope, deps, {
          tc,
          tool,
          iteration: batch.iteration,
          callArguments,
          historyForCallbacks,
          runIdentity: batch.runIdentity,
          env: batch.env,
          oneQuestionAsked: batch.oneQuestionAsked,
          resolved,
          decisionLedger: operations.decisionLedger,
          inputs: batch.inputs,
          invalidateViews,
          execution,
          outcome,
          askedLayer: batch.askedLayer,
          resolution,
          assertComponentDeliverable: operations.assertComponentDeliverable,
          newHistory: batch.newHistory,
          startMs,
          fileScript: operations.fileScript,
          proposedProgram,
          programOfCall: operations.programOfCall,
        });
        if (pause !== undefined) return { kind: 'paused', pause };
      }
      // The keys the tool will run with a different value for than the
      // model proposed — a link's rewrite, or a key the tool's own
      // redaction hides (`../../../../toolShownArgs.ts` · `changedArgKeys`).
      // Taken HERE, before anything executes (names only), and judged again
      // below only on a redrawn copy the tool never holds: nothing the tool
      // writes into its arguments can ride `tool_end`.
      const judgedOn = callArguments.chainedArgs;
      let changedKeys = changedArgKeys(args, shownArgsOf(tool, judgedOn));
      // Tool-args validation (#9) — AFTER the permission gate (policy must
      // see every attempted call, valid or not) and BEFORE credential
      // resolution (never acquire credentials for a call that won't run).
      // On 'enforce' mismatch the tool is NOT executed; the model gets a
      // structured retry message as the tool result and corrects its args
      // on the next ReAct iteration. Unknown tools keep the existing
      // "Unknown tool" path below — validation only applies to resolved
      // tools (their inputSchema is the contract the LLM was shown).
      // (`argsRejected` is declared above the middleware chain: the inputs
      // layer's refusals land in the same shape, before the chain.)
      if (!execution.denied && !argumentGate.argsRejected && tool) {
        const invalidArgs = operations.argumentRefusal(scope, tool, callArguments.callArgs, {
          ...callOccurrenceField(tc.callOccurrenceKey),
          toolName: tc.name,
          toolCallId: tc.id,
          iteration: batch.iteration,
        });
        if (invalidArgs !== undefined) {
          argumentGate.argsRejected = true;
          outcome.error = true;
          outcome.result = invalidArgs;
          if (
            isHiddenSkillRead(tool, callArguments.callArgs, {
              hiddenSkillIds: scope.hiddenSkillIds,
            })
          ) {
            await askSkillRead(askCapability, operations.permissionChecker, {
              toolName: tc.name,
              args: callArguments.callArgs,
              auditOnly: true,
              currentSkillId: () => scope.currentSkillId,
              parked: () => operations.parkedNow(scope),
            });
          }
        }
      }
      const registration = tool && initialArgumentConstraintOf(tool);
      if (tool && registration && !execution.denied && !argumentGate.argsRejected) {
        argumentAdmission = await admitConstraint({
          scope,
          registration,
          tool,
          tc,
          batch,
          resolved,
          callArguments,
          execution,
          outcome,
          argumentGate,
          permissions: { checkPermission, askCapability, permissionChecker },
          runFactsOf: operations.runFactsOf,
        });
      }
      // ── Skill-activation gate (9.11.0) — `access/skillReadQuestion.ts` ──
      // After arg validation (the id judged is the one that will run) and
      // before check-in, credentials and execute; the inner call asks it too.
      if (!execution.denied && !argumentGate.argsRejected) {
        await askSkillRead(askCapability, operations.permissionChecker, {
          toolName: tc.name,
          args: callArguments.callArgs,
          currentSkillId: () => scope.currentSkillId,
          parked: () => operations.parkedNow(scope),
        });
      }
      // ── Check-in gate (evidence-carrying human consent) ──────────────
      // Ordered AFTER the permission gate + arg-validation (a call the policy
      // denied or that has invalid args never asks a human) and BEFORE
      // credential resolution + execute (never acquire credentials for a call
      // awaiting consent — that's the whole point of "consent WITH the
      // receipts"). Fires ONLY when the tool declared `checkIn` and it trips,
      // so tools without the field are byte-identical (no gate, no events, no
      // pause). Rides the EXISTING pause machinery: returning a defined value
      // triggers the footprintjs checkpoint, exactly like `pauseHere`.
      if (
        !execution.denied &&
        !argumentGate.argsRejected &&
        tool &&
        tool.checkIn !== undefined &&
        deps.checkIn
      ) {
        const pause = await admitCheckInCall(scope, deps, {
          historyForCheckIn: operations.historyForCheckIn,
          historyForCallbacks,
          tool,
          viewOf,
          callArguments,
          iteration: batch.iteration,
          tc,
          askedLayer: batch.askedLayer,
          resolved,
          decisionLedger: operations.decisionLedger,
          consentGate,
          outcome,
          resolution,
          assertComponentDeliverable: operations.assertComponentDeliverable,
          env: batch.env,
          newHistory: batch.newHistory,
          startMs,
          fileScript: operations.fileScript,
          proposedProgram,
          programOfCall: operations.programOfCall,
        });
        if (pause !== undefined) return { kind: 'paused', pause };
      }
      if (!execution.denied && !argumentGate.argsRejected && !consentGate.checkInRefused) {
        const wanted: CallArtifactInputs = {
          // ── Declared artifact arguments (9.22.0) ──────────────────────
          // The `needs` precedent applied to data: resolve the tool's
          // declared `wants` refs BEFORE credential resolution (never
          // acquire credentials for a call that won't run) and BEFORE
          // execute — a stale/unknown/wrong-kind ref never reaches the
          // tool; the model reads a teaching refusal listing the live refs
          // of the wanted kind. On success `callArgs` carries the RESOLVED
          // DATA and `ctx.wanted` the claim tickets. Tools without `wants`
          // take the exact path they always took.
          wantedMeta: undefined,
          wantsBlocked: false,
        };
        if (tool?.wants !== undefined) {
          await admitWantedArguments(scope, {
            canDisclose: operations.permissionChecker ? permissionCurrent : undefined,
            resolveWantsAtDispatch: operations.resolveWantsAtDispatch,
            runId: operations.runFactsOf(scope)?.runId,
            callIndex,
            proposedArgs: batch.frozenArgsAt(callIndex),
            history: batch.newHistory,
            tc,
            tool,
            callArguments,
            wanted,
            outcome,
          });
        }
        const authorization: CallCredentialInput = {
          resolvedCredential: undefined,
          credentialBlocked: false,
        };
        const need = wanted.wantsBlocked ? undefined : tool?.needs;
        if (need) {
          const pause = await admitToolCredential(scope, deps, {
            emitSecurity,
            need,
            credentialsIn: operations.credentialsIn,
            runIdentity: batch.runIdentity,
            initialAdmission: argumentAdmission?.receipt,
            runFactsOf: operations.runFactsOf,
            authorization,
            onAuthorizationRequired: operations.onAuthorizationRequired,
            oneQuestionAsked: batch.oneQuestionAsked,
            newHistory: batch.newHistory,
            tc,
            startMs,
            callArguments,
            resolved,
            fileScript: operations.fileScript,
            tool,
            iteration: batch.iteration,
            proposedProgram,
            programOfCall: operations.programOfCall,
            outcome,
            askedLayer: batch.askedLayer,
            resolution,
          });
          if (pause !== undefined) return { kind: 'paused', pause };
        }
        if (!authorization.credentialBlocked && !wanted.wantsBlocked) {
          const pause = await invokeInitialTool(scope, deps, {
            argumentAdmission,
            tool,
            resolved,
            tc,
            dispatchRoster: operations.dispatchRoster,
            noteOffWire: operations.noteOffWire,
            iteration: batch.iteration,
            callArguments,
            env: batch.env,
            credentialsIn: operations.credentialsIn,
            emitSecurity,
            hasCredentials: operations.hasCredentials,
            authorization,
            toolArtifacts: operations.toolArtifacts,
            wanted,
            toolProgress: operations.toolProgress,
            sessionContext: operations.sessionContext,
            toolDispatchCtx: operations.toolDispatchCtx,
            historyForCallbacks,
            searchFunnel: operations.searchFunnel,
            execution,
            runFactsOf: operations.runFactsOf,
            programOfCall: operations.programOfCall,
            outcome,
            takeCodeRun: operations.takeCodeRun,
            warnEffect: operations.warnEffect,
            declareCoverage: operations.declareCoverage,
            declareSemantics: operations.declareSemantics,
            refuseOverCeiling: operations.refuseOverCeiling,
            judgeColumns: operations.judgeColumns,
            endCall: operations.endCall,
            oneQuestionAsked: batch.oneQuestionAsked,
            assertComponentDeliverable: operations.assertComponentDeliverable,
            newHistory: batch.newHistory,
            startMs,
            declareRaisedAbsence: operations.declareRaisedAbsence,
            fileScript: operations.fileScript,
            proposedProgram,
            askedLayer: batch.askedLayer,
            resolution,
          });
          if (pause !== undefined) return { kind: 'paused', pause };
          // A time redraw replaces the record's copy with one the tool
          // never held. Recompute the keys to match what the tool ran with.
          if (callArguments.chainedArgs !== judgedOn) {
            changedKeys = changedArgKeys(args, shownArgsOf(tool, callArguments.chainedArgs));
          }
        }
      }
      const skillRoute: CallSkillRoute = {
        // ── Skill-graph read_skill GATE ────────────────────────
        // Reject a read_skill jump OUTSIDE the reachable set from the current
        // cursor: replace the result with a re-prompt naming the allowed ids (so
        // the model re-picks) and skip the activation below — cursor + activations
        // stay unchanged. Off when no skillGraph (deps.allowedSkillIds undefined),
        // so plain read_skill agents are byte-for-byte unaffected.
        //
        // The allowed set is two kinds of id, and the difference is the whole
        // design (8.4.0): a HOP — a skill the graph routes, reachable from where
        // the cursor stands — and an OPEN skill, one the graph never wires (a
        // `.selfExplain()` debug skill, a `.skill()` registered beside the graph,
        // a skill listed in `skills[]` and wired to nothing). Both activate; only a
        // hop moves the cursor. Before 8.4.0 the open ones were offered in
        // read_skill's own menu and then rejected on every single call — the
        // library refused its own flagship debug feature under its own routing
        // feature, and the model could burn a whole run re-asking.
        skillRejected: false,
        skillHop: false,
      };
      const listedSkillReader = deps.listedScopedTools !== undefined && isLibrarySkillReader(tool);
      applyReadSkillRoute(scope, deps, {
        tc,
        listedSkillReader,
        history: batch.newHistory,
        iteration: batch.iteration,
        parkedNow: operations.parkedNow,
        noteSkillRefusal: operations.noteSkillRefusal,
        outcome,
        execution,
        callArguments,
        skillRoute,
      });

      // ── skip_step bookkeeping (9.18.0) ─────────────────────────────
      // Same block as the read_skill gate, same mechanism: the stage
      // OVERWRITES the tool's placeholder with the authoritative sentence
      // BEFORE the after-tool moment, so governance rules and the cap
      // compose over what the model will actually read, on both channels.
      // Postures never gate it — skipping is judgment inside a step, not
      // routing. Zero-cost gate: `stepPlanFor` is undefined on every agent
      // without a stepped skill.
      if (
        operations.frameworkSkipStepAnswered(tc.name, tool) &&
        !outcome.error &&
        !execution.denied
      ) {
        outcome.result = operations.applySkipStep(scope, {
          args: callArguments.callArgs,
          toolCallId: tc.id,
          iteration: batch.iteration,
        });
      }

      // ── present bookkeeping (9.22.0) ───────────────────────────────
      // Same mechanism as skip_step: the auto-attached placeholder ran;
      // the stage overwrites its result with the description snapshot (or
      // the teaching refusal) BEFORE the after-tool moment, so governance
      // and the caps compose over what the model will actually read. A
      // miss is an errored call: the model holds no presentation, and a
      // procedure step whose tool presented nothing must not advance.
      if (
        operations.hasAutomaticPresent &&
        tc.name === PRESENT_TOOL_NAME &&
        execution.executed &&
        !outcome.error &&
        !execution.denied
      ) {
        const presented = await operations.applyPresent(scope, {
          ...callOccurrenceField(tc.callOccurrenceKey),
          args: callArguments.callArgs,
          toolCallId: tc.id,
          iteration: batch.iteration,
        });
        outcome.result = presented.text;
        if (!presented.ok) outcome.error = true;
      }

      const { capped, modelResult, modelResultCapped, toolResultDisposition, toolSkillBody } =
        await finalizeCallResult(scope, operations, {
          tool,
          tc,
          batch,
          callArguments,
          execution,
          outcome,
          skillRejected: skillRoute.skillRejected,
          sourceEvidenceArmed: deps.sourceEvidenceConfig !== undefined,
          libraryBody: listedSkillReader,
        });

      const durationMs = Date.now() - startMs;
      recordCallSettlement(scope, {
        fileScript: operations.fileScript,
        tool,
        tc,
        iteration: batch.iteration,
        proposedProgram,
        execution,
        programOfCall: operations.programOfCall,
        callArguments,
        emitToolEnd: operations.emitToolEnd,
        capped,
        durationMs,
        outcome,
        modelResult,
        changedKeys,
      });
      const delivery: CallDelivery = {
        resultStr: typeof modelResult === 'string' ? modelResult : safeStringify(modelResult),
        modelResultCapped,
        toolResultDisposition,
        ...(toolSkillBody !== undefined && { toolSkillBody }),
      };
      recordServedLimits(
        scope,
        { toolName: tc.name, toolCallId: tc.id, ...callOccurrenceField(tc.callOccurrenceKey) },
        execution.toolResultExecution === 'returned' &&
          !outcome.error &&
          !execution.denied &&
          !execution.ceilingRefused &&
          !execution.haltContext &&
          !skillRoute.skillRejected,
        toolResultDisposition,
        capped.cut,
        execution,
        delivery.resultStr,
      );
      landCallResult(scope, deps, {
        delivery,
        execution,
        tc,
        outcome,
        skillRoute,
        callArguments,
        readSkillStepIntroFor: operations.readSkillStepIntroFor,
        applyStepReturn: operations.applyStepReturn,
        iteration: batch.iteration,
        applyToolEffects: operations.applyToolEffects,
        transitionState: batch.transitionState,
        runFactsOf: operations.runFactsOf,
        tool,
        repeatLedgers: operations.repeatLedgers,
        inputs: batch.inputs,
        resolution,
        args,
        noteOptionsFor: operations.noteOptionsFor,
        newHistory: batch.newHistory,
        batchResults: batch.batchResults,
      });
      await judgeLanded(
        scope,
        deps.findingsJudge,
        execution.executed && !execution.denied && !skillRoute.skillRejected,
        {
          toolName: tc.name,
          result: delivery.resultStr,
          toolCallId: tc.id,
          ...callOccurrenceField(tc.callOccurrenceKey),
        },
        batch.iteration,
        operations.turnStampOf(scope),
      );
      activateLandedSkill(scope, deps, { tc, outcome, execution, skillRoute, callArguments });
      if (execution.haltContext) {
        haltLandedCall(scope, {
          haltContext: execution.haltContext,
          emitSecurity,
          tc,
          newHistory: batch.newHistory,
          iteration: batch.iteration,
          callArguments,
        });
        return { kind: 'halted' };
      }

      return { kind: 'landed' };
    } catch (error) {
      execution.resultFinalizer?.withheld();
      throw error;
    } finally {
      execution.resultFinalizer?.close();
    }
  };
  return dispatchCall;
}
