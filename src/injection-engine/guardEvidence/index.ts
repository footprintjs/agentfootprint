import { SERVED_PLACEHOLDER } from '../../redaction/placeholder.js';
import { runKeepsOut } from '../../redaction/runRedaction.js';
import type { CursorMove, GuardEvaluation } from '../skillGraph.js';
import { GUARD_HOP_KEYS } from '../skillGuard.js';

/** Copy the decided guard rows for recording while their original keys are still available. */
export function guardEvidence(
  scope: object,
  move: CursorMove,
  resultSource: 'lastToolResult' | 'toolResults',
) {
  const keepsOut = (key: string): boolean =>
    runKeepsOut(scope, key) ||
    // A result field, including a named JSON field, cannot disclose a hidden body.
    ((key === 'result' || !GUARD_HOP_KEYS.some((hopKey) => hopKey === key)) &&
      (runKeepsOut(scope, 'result') || runKeepsOut(scope, resultSource)));
  return {
    ...(move.guard !== undefined && { guard: copyGuardEvaluation(move.guard, keepsOut) }),
    ...(move.guardsClosed !== undefined &&
      move.guardsClosed.length > 0 && {
        guardsClosed: move.guardsClosed.map((guard) => copyGuardEvaluation(guard, keepsOut)),
      }),
  };
}

function copyGuardEvaluation(guard: GuardEvaluation, keepsOut: (key: string) => boolean) {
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
      actualSummary: keepsOut(condition.key) ? SERVED_PLACEHOLDER : condition.actualSummary,
      passed: condition.passed,
    })),
  };
}
