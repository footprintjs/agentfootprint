import type { FixedRouteRationale } from '../../../events/payloads.js';
import { readCallOccurrenceKey } from '../../../lib/callOccurrence.js';
import type { EmitEvent, FlowDecisionEvent, FlowAttemptEvent } from 'footprintjs';

/** An observer can only describe the events it actually received. */
export interface NativeDecision {
  readonly stage: string;
  readonly kind:
    | 'http'
    | 'timeout'
    | 'permission'
    | 'checker'
    | 'routing'
    | 'branch'
    | 'retry'
    | 'schema';
  readonly result: string;
  /** Native attempt series or a branch rule ordinal. No business values. */
  readonly series?: string;
  readonly ordinal?: number;
  readonly iteration?: number;
  readonly input?: string;
  readonly count?: number;
  readonly elapsedMs?: number;
  readonly through?: number;
  readonly logRunId?: string;
  readonly drillPath?: readonly string[];
  readonly occurrence?: string;
  readonly inputs?: number;
}

const causes = new Map<string, string>([
  ['LLM produced no tool calls — final answer', 'no-calls'],
  ['maxIterations reached — forcing final', 'iteration-limit'],
  ['costBudget reached (onExceed: halt) — forcing final', 'cost-limit'],
  [
    'tools are off after the evidence revision (answer validation enforces) — forcing final',
    'tools-disabled',
  ],
] satisfies [FixedRouteRationale, string][]);
const routes = [
  'tool-calls',
  'final',
  'output-retry',
  'step-nudge',
  'evidence-recheck',
  'negative-recheck',
  'answer-review',
  'wrap-up',
];

export function branch({
  traversalContext: context,
  evidence,
  chosen,
}: FlowDecisionEvent): NativeDecision | undefined {
  if (!context) return;
  // FlowDecisionEvent.chosen carries the display name. Evidence uses the branch ID.
  const id = evidence?.chosen ?? chosen;
  const match = evidence?.rules.find((row) => row.matched && row.branch === id);
  const result = routes.includes(id)
    ? id
    : match
    ? 'matched'
    : evidence?.default === id
    ? 'default'
    : 'other';
  return {
    stage: context.runtimeStageId,
    kind: 'branch',
    result,
    ...(match && {
      ordinal: match.ruleIndex,
      input: match.type,
      inputs: match.type === 'filter' ? match.conditions.length : match.inputs.length,
    }),
    ...(evidence && { count: evidence.rules.length }),
  };
}

export function transport({
  traversalContext: context,
  record,
}: FlowAttemptEvent): NativeDecision | undefined {
  if (!context) return;
  const http =
    record.kind === 'observed' &&
    record.source === 'invokeModelGateway' &&
    (record.target === 'model.gateway.invoke.http' ||
      record.target === 'model.gateway.stream.http');
  if (!http && record.outcome !== 'timeout') return;
  return {
    stage: context.runtimeStageId,
    kind: http ? 'http' : 'timeout',
    result: record.outcome,
    series: record.series,
    ordinal: record.attempt,
    elapsedMs: record.durationMs,
    ...(http && { input: record.target }),
  };
}

function numeric(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
}

/** Read the served projection only. Never recover withheld details from an unredacted sibling. */
export function decisionFrom(event: EmitEvent): NativeDecision | undefined {
  const { name, payload, runtimeStageId: stage, sourcePosition: source } = event;
  const address = {
    stage,
    ...(source && {
      through: source.committedThroughIdx,
      logRunId: source.logRunId,
      drillPath: Object.freeze([...source.drillPath]),
    }),
  };
  const field = (k: string) =>
    payload && typeof payload === 'object'
      ? (Object.getOwnPropertyDescriptor(payload, k)?.value as unknown)
      : undefined;
  const word = (k: string, allowed: readonly string[]) => {
    const value = field(k);
    return typeof value === 'string' && allowed.includes(value) ? value : 'unavailable';
  };
  const iteration = field('iteration');
  switch (name) {
    case 'agentfootprint.agent.route_decided': {
      const n = field('iterIndex');
      const rationale = field('rationale');
      const input = typeof rationale === 'string' ? causes.get(rationale) : undefined;
      return {
        ...address,
        ...(input && { input }),
        kind: 'routing',
        result: word('chosen', routes),
        ...(numeric(n) && { iteration: n }),
      };
    }
    case 'agentfootprint.permission.check': {
      const occurrence =
        payload && typeof payload === 'object' ? readCallOccurrenceKey(payload) : undefined;
      return {
        ...address,
        ...(occurrence && { occurrence }),
        ...(numeric(iteration) && { iteration }),
        kind: 'permission',
        result: word('result', ['allow', 'deny', 'halt', 'gate_open']),
        input: word('capability', [
          'tool_call',
          'memory_read',
          'memory_write',
          'external_net',
          'user_data',
          'skill_read',
        ]),
      };
    }
    case 'agentfootprint.agent.evidence_checked': {
      const count = field('lookedUp');
      return {
        ...address,
        kind: 'checker',
        result: word('action', ['grounded', 'revision-asked', 'flagged', 'refused']),
        input: word('posture', ['rails', 'assist', 'guard']),
        ...(numeric(count) && { count }),
        ...(numeric(iteration) && { iteration }),
      };
    }
    case 'agentfootprint.agent.output_schema_validation_failed':
      return {
        ...address,
        kind: 'schema',
        result: 'failed',
        ...(numeric(iteration) && { iteration }),
      };
    case 'agentfootprint.error.retried':
    case 'agentfootprint.reliability.retried': {
      const n = field('attempt');
      return { ...address, kind: 'retry', result: 'retry', ...(numeric(n) && { ordinal: n }) };
    }
  }
  return;
}
