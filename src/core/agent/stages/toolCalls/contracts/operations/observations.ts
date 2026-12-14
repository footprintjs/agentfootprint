import type { TypedScope } from 'footprintjs';
import type { AgentState } from '../../../../types.js';
import type { AgentfootprintEventMap } from '../../../../../../events/registry.js';

/** Explicit callback contract for existing observations operations. */
export interface ToolObservationsOperations {
  /** `tool` — the resolved tool, whose argument view the event's `shownArgs` applies. */
  readonly emitToolStart: (
    scope: TypedScope<AgentState>,
    payload: AgentfootprintEventMap['agentfootprint.stream.tool_start']['payload'],
    tool?: unknown,
    protectProposal?: boolean,
  ) => void;
  readonly emitToolEnd: (
    scope: TypedScope<AgentState>,
    toolName: string,
    payload: AgentfootprintEventMap['agentfootprint.stream.tool_end']['payload'],
    ran: boolean,
    declaredStatus?: string | undefined,
    negativeResultId?: string,
    refusalArgs?: Readonly<Record<string, unknown>>,
    pendingAtReturn?: true,
  ) => void;
}
