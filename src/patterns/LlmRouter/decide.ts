import type { TypedScope } from 'footprintjs';
import { typedEmit } from '../../recorders/core/typedEmit.js';
import type { RoutingDecision } from '../routing.js';
import type { ParseDecision, RouterStepState } from './types.js';

export function makeDecide(
  routerId: string,
  knownIds: ReadonlySet<string>,
  record: (decision: RoutingDecision) => void,
  parseDecision: ParseDecision,
) {
  const decide = (scope: TypedScope<RouterStepState>): RoutingDecision => {
    const input = (scope.routerInput as string) ?? '';
    const raw = (scope.rawDecision as string) ?? '';
    const decision = parseDecision(raw, input);
    record(decision);

    const inRoster = decision.agentId !== undefined && knownIds.has(decision.agentId);
    // Scope writes ARE the trace — the commit log carries what was
    // chosen and why, correlated to this stage's runtimeStageId.
    scope.chosenAgentId = decision.agentId ?? '';
    scope.agentInRoster = inRoster;
    scope.handoffMessage = decision.message;
    scope.routingReason = decision.reason ?? '';

    const rationale =
      decision.agentId === undefined
        ? 'router returned a final answer — no agent selected'
        : inRoster
        ? `router chose '${decision.agentId}'`
        : `router named '${decision.agentId}', which is not in the roster`;

    typedEmit(scope, 'agentfootprint.composition.route_decided', {
      conditionalId: routerId,
      chosen: decision.agentId ?? 'done',
      rationale,
      // Trace-only. The reason never re-enters a prompt. `inRoster`
      // rides along only when an agent was actually named.
      evidence: {
        reason: decision.reason ?? null,
        ...(decision.agentId !== undefined && { inRoster }),
      },
    });

    return Object.freeze({ ...decision });
  };
  return decide;
}
