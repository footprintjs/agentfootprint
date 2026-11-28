import { SERVED_PLACEHOLDER } from '../../redaction/placeholder.js';
import { runKeepsOut } from '../../redaction/runRedaction.js';
import type { CursorMove, GuardEvaluation } from '../skillGraph.js';

/** Copy the decided guard rows for recording while their original keys are still available. */
export function guardEvidence(scope: object, move: CursorMove) {
  return {
    ...(move.guard !== undefined && { guard: copyGuardEvaluation(scope, move.guard) }),
    ...(move.guardsClosed !== undefined &&
      move.guardsClosed.length > 0 && {
        guardsClosed: move.guardsClosed.map((guard) => copyGuardEvaluation(scope, guard)),
      }),
  };
}

function copyGuardEvaluation(scope: object, guard: GuardEvaluation) {
  return {
    from: guard.from,
    to: guard.to,
    toolName: guard.toolName,
    ...(guard.toolCallId !== undefined && { toolCallId: guard.toolCallId }),
    verdict: guard.verdict,
    conditions: guard.conditions.map((condition) => ({
      key: condition.key,
      op: condition.op,
      value: Array.isArray(condition.value) ? [...condition.value] : condition.value,
      actualSummary: runKeepsOut(scope, condition.key)
        ? SERVED_PLACEHOLDER
        : condition.actualSummary,
      passed: condition.passed,
    })),
  };
}
