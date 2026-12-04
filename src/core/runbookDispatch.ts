import type { RedactionPolicy } from 'footprintjs';
import type { RunbookInvocationFacts } from './runbook/types.js';
import type { ToolDispatch, ToolExecutionContext } from '../tools/tools.js';

export interface ObservedInnerCall {
  readonly context: Pick<ToolExecutionContext, 'progress'>;
  start(): void;
  end(entered: boolean, outcome: 'returned' | 'threw' | 'paused' | 'refused'): void;
}

export interface RunbookDispatchObserver {
  readonly callerPolicy?: RedactionPolicy;
  readonly facts: RunbookInvocationFacts;
  child(
    toolName: string,
    toolCallId: string,
    sequence: number,
    signal?: AbortSignal,
  ): ObservedInnerCall;
}

interface Enrollment {
  readonly outerToolCallId: string;
  readonly tools: ToolDispatch;
  readonly callerPolicy?: RedactionPolicy;
  readonly facts: RunbookInvocationFacts;
}

type Enroll = (policy?: RedactionPolicy) => Enrollment;
const owners = new WeakMap<ToolDispatch, Enroll>();

/** Only an Agent-issued dispatch can open an observed view onto its own admission queue. */
export function bindRunbookDispatch(tools: ToolDispatch, enroll: Enroll): ToolDispatch {
  owners.set(tools, enroll);
  return tools;
}

export function enrollRunbookDispatch(
  tools?: ToolDispatch,
  policy?: RedactionPolicy,
): Enrollment | undefined {
  return tools === undefined ? undefined : owners.get(tools)?.(policy);
}
