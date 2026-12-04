import {
  markPlacedResultRead,
  captureDatasetLimit,
  type PendingDatasetLimits,
} from '../../../honesty/libraryResultLimits.js';
import type { ToolCallsHandlerDeps } from '../contracts/handlerDeps.js';
import type { TypedScope } from 'footprintjs';
import type { AgentState } from '../../../types.js';
import {
  checkerGoverns,
  type LLMMessage,
  type PermissionRequest,
} from '../../../../../provider-contract/types.js';
import { bindSkillListingAccess } from '../../../../../tools/skillListingAccess.js';
import { hiddenSkillIdsFor } from '../../../../../security/skillVisibility.js';
import { hasSkillClaim, type SkillRoleView } from '../../../skillContext/toolVisibility.js';
import { resolveSkillToolForRole } from '../../toolResolver.js';
import type { ToolExecutionContext } from '../../../../../tools/tools.js';
import type {
  AgentfootprintEventType,
  AgentfootprintEventMap,
} from '../../../../../events/registry.js';
import { typedEmit } from '../../../../../recorders/core/typedEmit.js';
import {
  type ArtifactEventFact,
  unconfiguredArtifacts,
  type ToolArtifacts,
  bindArtifacts,
} from '../../../../../artifacts/capability.js';
import { observeRunbook, runbookFactsOf } from '../observation/runbookObserver.js';
import { agentToolDispatch } from '../../../toolDispatch.js';
import { trialHostFor } from '../../../innerArtifactTrial/authority.js';
import { recordInnerToolCall } from '../../../innerToolCalls.js';
import { prepareInnerCallRecord } from '../../../innerCallPolicyArgs.js';
import { buildInnerCallGates } from '../access/innerCallGates.js';
import { skillReadArgumentIssue } from '../../../skillContext/readSkillArguments.js';
import { policyInForce } from '../../../../../redaction/runRedaction.js';
import { reportingCredentials } from '../decorators/reportingCredentials.js';
import { bindToolSecurityEvents } from '../../../toolSecurityEvents.js';
import { requestEvidenceFor } from '../../../../../tools/requestEvidence.js';
import { mcpClientUseFor } from '../../../../../tools/mcpClientUse.js';
import type { ArtifactScope } from '../../../../../artifacts/types.js';
import type { ToolContextOperations } from '../contracts/operations/context.js';
import type { ToolResourcesOperations } from '../contracts/operations/resources.js';
import type { ToolCredentialsOperations } from '../contracts/operations/credentials.js';
import type { ToolProgressOperations } from '../contracts/operations/progress.js';
import type { ToolCatalogOperations } from '../contracts/operations/catalog.js';
import { bindRecordedInnerParent, type OuterCallBinding } from '../../../innerCallOuter.js';
import { initialArgumentConstraintOf } from '../../../../../tools/initialArgumentConstraint.js';
import { recordSourceClock } from '../evidence/sourceClock.js';
import { madeInRun } from '../evidence/madeInRun.js';
import { createSourceEvidenceAccess } from '../../../sourceEvidence/access.js';
import { sourcePublicationSink } from '../../../sourceEvidence/publications.js';
import { permitSourceEvidence } from '../../../sourceEvidence/permissions.js';
import { bindSourceEvidenceAccess } from '../../../../../tools/sourceEvidenceAccess.js';
import { callOccurrenceField, type CallOccurrenceKey } from '../../../../../lib/callOccurrence.js';

interface ToolContextOperationsLinks {
  readonly runFactsOf: ToolResourcesOperations['runFactsOf'];
  readonly registryByName: ToolCallsHandlerDeps['registryByName'];
  readonly credentialsIn: ToolCredentialsOperations['credentialsIn'];
  readonly hasCredentials: boolean;
  readonly toolProgress: ToolProgressOperations['toolProgress'];
  readonly lookupTool: ToolCatalogOperations['lookupTool'];
  /** Read only when an inner `read_skill` is put to the skill-read question. */
  readonly parkedNow: ToolCatalogOperations['parkedNow'];
}

/** Compose the existing context callbacks once for this handler. */
export function buildToolContextOperations(
  deps: Pick<
    ToolCallsHandlerDeps,
    | 'emitForRun'
    | 'currentRun'
    | 'sourceConsultation'
    | 'isRunRetired'
    | 'isOwnRun'
    | 'time'
    | 'artifactStore'
    | 'pointerLiveness'
    | 'sourceEvidenceConfig'
    | 'permissionChecker'
    | 'toolClaimants'
    | 'toolMiddleware'
  >,
  links: ToolContextOperationsLinks,
): ToolContextOperations {
  const recordArgumentRefusals = [...links.registryByName.values()].some(
    (tool) => initialArgumentConstraintOf(tool) !== undefined,
  );
  const governsSkillRole = checkerGoverns(deps.permissionChecker, 'skill_read');
  const skillListingIn = (
    scope: TypedScope<AgentState>,
    binding: OuterCallBinding,
    inner: boolean,
  ) => {
    const checker = deps.permissionChecker;
    return bindSkillListingAccess({
      ...(governsSkillRole &&
        checker !== undefined && {
          hiddenIdsFor: (ids, signal) =>
            hiddenSkillIdsFor(
              checker,
              ids,
              scope.runIdentity as PermissionRequest['identity'],
              signal,
            ),
        }),
      record: (ids, text) => binding.recordSkillListing(ids, text, inner),
    });
  };
  const lookupInnerTool = (
    scope: TypedScope<AgentState>,
    name: string,
    liveRole?: SkillRoleView,
  ) => {
    const tool = links.registryByName.get(name);
    if (!governsSkillRole || tool === undefined) return tool;
    const claims = deps.toolClaimants?.get(name) ?? [];
    if (!hasSkillClaim(tool, claims)) return tool;
    return resolveSkillToolForRole(
      { tool, party: { channel: 'skill' } },
      claims,
      liveRole === undefined ? scope.hiddenSkillIds : liveRole.hiddenSkillIds,
    ).tool;
  };
  const readerAccess = (
    scope: TypedScope<AgentState>,
    artifacts: ToolArtifacts,
    requester: string,
  ): object => {
    const options = deps.sourceEvidenceConfig;
    if (options === undefined) return {};
    const nativeRun = links.runFactsOf(scope)?.runId;
    return bindSourceEvidenceAccess(
      createSourceEvidenceAccess({
        options,
        artifacts,
        index: () => scope.sourceEvidence,
        currentProducer: (name) => links.lookupTool(name),
        active: () =>
          !deps.isRunRetired() &&
          deps.currentRun?.().runId === nativeRun &&
          scope.policyHaltReason === undefined,
        permit: (candidate, context) => {
          const tool = links.lookupTool(candidate.producer.name);
          return tool === undefined
            ? Promise.resolve(false)
            : permitSourceEvidence(
                scope,
                deps.permissionChecker,
                tool,
                candidate,
                context,
                requester,
              );
        },
      }),
    );
  };
  /**
   * `ctx.artifacts` + `ctx.hasArtifacts` for one dispatch — the claim-check
   * capability, shaped exactly like `ctx.credentials` (9.21.0).
   *
   * The SCOPE is `scope.runIdentity` — the tuple the seed stage committed and
   * memory already scopes on (an anonymous run isolates to its own runId, a
   * session-bound run to its sessionId, an identity-carrying run to the
   * caller's tenant/principal). Composed HERE, where the tool cannot reach:
   * the capability closes over it, so a ref alone opens nothing and a tool
   * can never widen the scope it resolves under. Detached to a plain object
   * so the store never holds a live scope proxy.
   *
   * Every fact the capability reports rides the ordinary emit channel via
   * `typedEmit`, mid-stage, carrying the real runtimeStageId — collected
   * during traversal, exactly like `credential.failed`. Payload bytes never
   * enter an event; the facts are meta only.
   *
   * The binding owns WHOSE RUN its facts are for: the run context is captured
   * here, when it is built. A fact that lands after that run ended — a tool
   * that fired a `put` without awaiting it, finishing during a later run on a
   * shared agent — goes out through `deps.emitForRun` stamped with the run it
   * was made in, never with whichever run is live then (which would put one
   * person's upload into another person's recording).
   *
   * With NO store attached the capability is the fail-closed teacher and no
   * runIdentity read happens — a storeless agent's trace stays byte-identical.
   */
  const toolArtifacts = (
    scope: TypedScope<AgentState>,
    toolName: string,
    toolCallId: string,
    capturePublications = false,
    callOccurrenceKey?: CallOccurrenceKey,
    binding?: OuterCallBinding,
    pending?: PendingDatasetLimits,
    registerPointerCleanup?: import('../../../../../artifacts/pointers.js').RegisterPointerCleanup,
  ): Pick<ToolExecutionContext, 'artifacts' | 'hasArtifacts'> => {
    const bindRun = links.runFactsOf(scope);
    const occurrence = callOccurrenceField(callOccurrenceKey);
    let retainPublication:
      | ((meta: import('../../../../../artifacts/types.js').ArtifactMeta) => void)
      | undefined;
    const emitFact = <K extends AgentfootprintEventType>(
      type: K,
      payload: AgentfootprintEventMap[K]['payload'],
    ): void => {
      const madeIn = bindRun?.runContext;
      const emitForRun = deps.emitForRun;
      if (
        madeIn !== undefined &&
        emitForRun !== undefined &&
        (deps.isRunRetired() || deps.currentRun?.().runId !== madeIn.runId)
      ) {
        emitForRun(type, payload as unknown as Record<string, unknown>, madeIn);
        return;
      }
      typedEmit(scope, type, payload);
    };
    const onEvent = (fact: ArtifactEventFact): void => {
      switch (fact.type) {
        case 'minted': {
          const meta = fact.meta;
          retainPublication?.(meta);
          emitFact('agentfootprint.artifacts.minted', {
            ref: meta.ref,
            kind: meta.kind,
            mediaType: meta.mediaType,
            bytes: meta.bytes,
            ...(meta.label !== undefined && { label: meta.label }),
            ...(meta.digest !== undefined && { digest: meta.digest }),
            ...(meta.expiresAt !== undefined && { expiresAt: meta.expiresAt }),
            ...(meta.origin !== undefined && { origin: meta.origin }),
            ...(meta.parentRefs !== undefined && { parentRefs: meta.parentRefs }),
            ...(meta.timeAxis !== undefined && { timeAxis: meta.timeAxis }),
            ...(meta.naiveCount !== undefined && { naiveCount: meta.naiveCount }),
            tool: toolName,
          });
          // Under `.time()` (step T8): a dataset whose declared axis names a
          // zone is a wall-clock source — one `source-clock` row per call and
          // zone, for the limits block's `Clocks` lines. Only in the run the
          // binding was made in (a late mint's run has ended).
          const activeRun =
            !deps.isRunRetired() &&
            (madeInRun(bindRun) === undefined || madeInRun(bindRun) === deps.currentRun?.().runId);
          if (
            activeRun &&
            binding !== undefined &&
            !binding.ended &&
            pending !== undefined &&
            meta.naiveCount !== undefined
          ) {
            captureDatasetLimit(pending, meta.ref, meta.naiveCount);
          }
          const zone = meta.timeAxis?.zone;
          if (deps.time !== undefined && zone !== undefined && activeRun) {
            recordSourceClock(scope, { toolCallId, toolName, ...occurrence }, zone);
          }
          return;
        }
        case 'resolved':
          if (
            fact.via === 'get' &&
            binding !== undefined &&
            !binding.ended &&
            !deps.isRunRetired() &&
            madeInRun(bindRun) === deps.currentRun?.().runId
          ) {
            markPlacedResultRead(scope, fact.ref);
          }
          emitFact('agentfootprint.artifacts.resolved', {
            ref: fact.ref,
            via: fact.via,
            kind: fact.kind,
            bytes: fact.bytes,
            tool: toolName,
          });
          return;
        case 'expired':
          emitFact('agentfootprint.artifacts.expired', {
            ref: fact.swept.ref,
            reason: fact.swept.reason,
            kind: fact.swept.kind,
            bytes: fact.swept.bytes,
            tool: toolName,
          });
          return;
        case 'refused':
          emitFact('agentfootprint.artifacts.refused', {
            op: fact.op,
            reason: fact.reason,
            ...(fact.ref !== undefined && { ref: fact.ref }),
            ...(fact.detail !== undefined && { detail: fact.detail }),
            tool: toolName,
          });
          return;
      }
    };
    const store = deps.artifactStore;
    if (store === undefined) {
      return { artifacts: unconfiguredArtifacts(onEvent), hasArtifacts: false };
    }
    const artifacts: ToolArtifacts = bindArtifacts(store, runScopeOf(scope), {
      ...(registerPointerCleanup && {
        registerPointerCleanup: (key, cleanup) => {
          if (binding?.ended || deps.isRunRetired()) throw new Error('No active pointer mint.');
          return registerPointerCleanup(key, cleanup);
        },
      }),
      origin: { ...(bindRun?.runId !== undefined && { runId: bindRun.runId }), toolCallId },
      onEvent,
    });
    if (capturePublications) retainPublication = sourcePublicationSink(artifacts);
    return { artifacts, hasArtifacts: true, ...readerAccess(scope, artifacts, toolName) };
  };

  /**
   * `ctx.tools` for one dispatch (9.76.0) — the run's own tool dispatch, so a
   * composed tool (runbookAsTool's procedure stages, or any tool that
   * composes) calls its ingredient tools through the SAME map the model
   * dispatches by, instead of importing modules and building a second query
   * stack.
   *
   * The inner context is the OUTER call's own facts with two deliberate
   * overrides: `hasArtifacts: false` with the fail-closed capability (an
   * inner tool must not mint claim tickets competing with the composed
   * answer's own — the one-chip-per-answer discipline), and a DERIVED
   * `toolCallId` (`<outer>#inner-<n>`) so an inner tool's progress reports
   * and kept records name the call they belong to without ever being
   * mistaken for a call the model made. No `tool_start`/`tool_end` fires for
   * an inner call — it is the outer call's work; `ctx.progress` is its
   * visible channel and the composed envelope its record.
   *
   * Each inner call passes the model call's gates (`../access/innerCallGates.ts`)
   * with the outer call's iteration and history, and leaves one row on
   * `innerToolCalls` (`../../../innerToolCalls.ts`) — gate or no gate. The
   * outer call's `binding` (`../../../innerCallOuter.ts`) ends the dispatch
   * when the outer `execute` settles and carries a checker's halt back.
   */
  const toolDispatchCtx = (
    scope: TypedScope<AgentState>,
    session: Parameters<ToolContextOperations['toolDispatchCtx']>[1],
    call: {
      readonly toolName: string;
      readonly toolCallId: string;
      readonly iteration: number;
      readonly initialCall?: Parameters<ToolContextOperations['toolDispatchCtx']>[2]['initialCall'];
      readonly callOccurrenceKey?: CallOccurrenceKey;
      /** The history the outer call's own gates were handed. */
      readonly history: () => LLMMessage[];
      readonly binding: OuterCallBinding;
    },
    signal?: AbortSignal,
    liveRole?: SkillRoleView,
  ) => {
    const host = trialHostFor(deps.artifactStore);
    const initial = call.initialCall;
    const runId =
      initial !== undefined && (host !== undefined || recordArgumentRefusals)
        ? links.runFactsOf(scope)?.runId
        : undefined;
    const occurrence = initial?.proposal.callOccurrenceKey;
    const nativeParent =
      typeof runId === 'string' &&
      runId.length > 0 &&
      deps.isOwnRun?.(scope) === true &&
      occurrence !== undefined
        ? { runId, callOccurrenceKey: occurrence, entered: () => call.binding.admitted().length }
        : undefined;
    const artifactParent =
      nativeParent !== undefined &&
      host !== undefined &&
      initial?.tool === host.parent &&
      deps.permissionChecker === host.checker &&
      !governsSkillRole
        ? { ...nativeParent, host }
        : undefined;
    const parent = recordArgumentRefusals ? nativeParent : artifactParent;
    if (parent !== undefined && initial !== undefined)
      bindRecordedInnerParent(initial.proposal, parent);
    const facts = runbookFactsOf(session);
    return {
      ...session,
      ...skillListingIn(scope, call.binding, false),
      tools: agentToolDispatch({
        outerToolCallId: call.toolCallId,
        observeRunbook: (policy) =>
          observeRunbook(
            scope,
            call,
            facts,
            links.toolProgress,
            () => !call.binding.ended && !signal?.aborted && !deps.isRunRetired(),
            policy,
          ),
        ...(parent !== undefined && { nativeParent: parent }),
        ...(artifactParent !== undefined && {
          artifactTrial: {
            parent: artifactParent,
            pointerLiveness: deps.pointerLiveness,
            scope: runScopeOf(scope),
            isCurrentRun: () =>
              !deps.isRunRetired() && deps.currentRun?.()?.runId === artifactParent.runId,
          },
        }),
        lookup: (name) => lookupInnerTool(scope, name, liveRole),
        ...(governsSkillRole && {
          skillArgumentIssue: (tool, args) =>
            skillReadArgumentIssue(
              tool,
              args,
              liveRole ?? { hiddenSkillIds: scope.hiddenSkillIds },
            ),
        }),
        gates: buildInnerCallGates(
          scope,
          deps,
          links.parkedNow,
          {
            toolCallId: call.toolCallId,
            iteration: call.iteration,
            history: call.history,
            binding: call.binding,
          },
          liveRole,
        ),
        record: (facts) => {
          recordInnerToolCall(
            scope,
            parent === undefined ? call : { ...call, nativeParent: parent },
            facts,
          );
          if (facts.entered && facts.tool !== undefined && !deps.isRunRetired()) {
            deps.sourceConsultation?.innerAttempt(scope, facts.toolName, facts.tool);
          }
        },
        prepareRecord: (tool, args) => prepareInnerCallRecord(scope, tool, args),
        outer: call.binding,
        ...(signal !== undefined && { signal }),
        innerContext: (name, innerId) => {
          // An inner call runs inside the same run, under the same policy.
          const redact = policyInForce(scope);
          const facts =
            deps.sourceEvidenceConfig !== undefined ? links.runFactsOf(scope) : undefined;
          return {
            toolCallId: innerId,
            iteration: call.iteration,
            ...skillListingIn(scope, call.binding, true),
            ...(signal && { signal }),
            ...(redact !== undefined && { redact }),
            credentials: reportingCredentials(
              links.credentialsIn(scope, links.registryByName.get(name)?.needs?.credential),
              bindToolSecurityEvents(scope, { toolCallId: innerId, iteration: call.iteration }),
              name,
            ),
            hasCredentials: links.hasCredentials,
            artifacts: unconfiguredArtifacts(),
            hasArtifacts: false,
            ...links.toolProgress(scope, {
              toolName: name,
              toolCallId: innerId,
              iteration: call.iteration,
            }),
            ...requestEvidenceFor(scope, {
              toolName: name,
              toolCallId: innerId,
              iteration: call.iteration,
            }),
            ...mcpClientUseFor(scope, { toolCallId: innerId }),
            ...(deps.sourceEvidenceConfig !== undefined && {
              ...(facts?.identity !== undefined && { identity: facts.identity }),
              ...(facts?.runId !== undefined && { runId: facts.runId }),
              ...(facts?.sessionId !== undefined && { sessionId: facts.sessionId }),
              ...readerAccess(
                scope,
                toolArtifacts(scope, name, innerId, false, undefined, call.binding).artifacts,
                name,
              ),
            }),
          };
        },
      }),
    };
  };

  /**
   * The run's artifact scope — `scope.runIdentity`, detached to a plain
   * object so no store or resolver ever holds a live scope proxy. ONE
   * composition shared by the capability binding, `wants` resolution,
   * `present`, and placement: four doors, one isolation rule, no drift.
   */
  const runScopeOf = (scope: TypedScope<AgentState>): ArtifactScope => {
    const identity = scope.runIdentity;
    return {
      conversationId: identity.conversationId,
      ...(identity.tenant !== undefined && { tenant: identity.tenant }),
      ...(identity.principal !== undefined && { principal: identity.principal }),
    };
  };

  return { toolArtifacts, toolDispatchCtx, runScopeOf };
}
