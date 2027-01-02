import type { AgentfootprintEventEnvelope, RunnerOutcomePayload } from '../types.js';
import type {
  CompositionEnterPayload,
  CompositionExitPayload,
  ParallelForkStartPayload,
  ParallelBranchCompletePayload,
  ParallelMergeEndPayload,
  ConditionalRouteDecidedPayload,
  LoopIterationStartPayload,
  LoopIterationExitPayload,
} from '../payloads.js';

/** Composition activity plus the one result returned to the caller. */
export interface CompositionEventMap {
  'agentfootprint.runner.outcome': AgentfootprintEventEnvelope<
    'agentfootprint.runner.outcome',
    RunnerOutcomePayload
  >;
  // composition
  'agentfootprint.composition.enter': AgentfootprintEventEnvelope<
    'agentfootprint.composition.enter',
    CompositionEnterPayload
  >;
  'agentfootprint.composition.exit': AgentfootprintEventEnvelope<
    'agentfootprint.composition.exit',
    CompositionExitPayload
  >;
  'agentfootprint.composition.fork_start': AgentfootprintEventEnvelope<
    'agentfootprint.composition.fork_start',
    ParallelForkStartPayload
  >;
  'agentfootprint.composition.branch_complete': AgentfootprintEventEnvelope<
    'agentfootprint.composition.branch_complete',
    ParallelBranchCompletePayload
  >;
  'agentfootprint.composition.merge_end': AgentfootprintEventEnvelope<
    'agentfootprint.composition.merge_end',
    ParallelMergeEndPayload
  >;
  'agentfootprint.composition.route_decided': AgentfootprintEventEnvelope<
    'agentfootprint.composition.route_decided',
    ConditionalRouteDecidedPayload
  >;
  'agentfootprint.composition.iteration_start': AgentfootprintEventEnvelope<
    'agentfootprint.composition.iteration_start',
    LoopIterationStartPayload
  >;
  'agentfootprint.composition.iteration_exit': AgentfootprintEventEnvelope<
    'agentfootprint.composition.iteration_exit',
    LoopIterationExitPayload
  >;
}
