import { SERVED_PLACEHOLDER } from '../../redaction/placeholder.js';
import { retainedStateValue, runKeepsOut } from '../../redaction/runRedaction.js';
import type { CursorMove, GuardEvaluation } from '../skillGraph.js';
import { GUARD_HOP_KEYS } from '../skillGuard.js';
import type { InjectionContext } from '../types.js';

const bodyProbe = { result: 'visible' };

/** Copy the decided guard rows for recording while their original keys are still available. */
export function guardEvidence(
  scope: object,
  move: CursorMove,
  batch: InjectionContext['toolResults'],
) {
  if (move.guard === undefined && !move.guardsClosed?.length) return {};
  const bodyKeptOut = toolBodyKeptOut(scope, batch);
  const copy = (guard: GuardEvaluation) => {
    const hideBody = bodyKeptOut(guard);
    return copyGuardEvaluation(
      guard,
      (key) =>
        runKeepsOut(scope, key) ||
        (hideBody && (key === 'result' || !GUARD_HOP_KEYS.some((hopKey) => hopKey === key))),
    );
  };
  return {
    ...(move.guard !== undefined && { guard: copy(move.guard) }),
    ...(move.guardsClosed !== undefined &&
      move.guardsClosed.length > 0 && { guardsClosed: move.guardsClosed.map(copy) }),
  };
}

/** Ask the run rule about body addresses using stand-ins instead of inspecting
 * the live result again. A repeated call address is visible only if every
 * matching body is visible. */
function toolBodyKeptOut(scope: object, batch: InjectionContext['toolResults']) {
  if (runKeepsOut(scope, 'result')) return () => true;
  if (batch === undefined) {
    const retained = retainedStateValue(scope, 'lastToolResult', bodyProbe) as
      | Partial<typeof bodyProbe>
      | undefined;
    return () => retained?.result !== bodyProbe.result;
  }

  const probes = batch.map(() => ({ ...bodyProbe }));
  const retained = retainedStateValue(scope, 'toolResults', probes);
  if (retained === probes) return () => false;
  if (!Array.isArray(retained)) return () => true;

  const retainedRows = retained as readonly (Partial<typeof bodyProbe> | undefined)[];
  const visible = new Map<string, boolean>();
  batch.forEach((row, index) => {
    const address = resultAddress(row);
    visible.set(
      address,
      visible.get(address) !== false && retainedRows[index]?.result === bodyProbe.result,
    );
  });
  return (guard: GuardEvaluation) => visible.get(resultAddress(guard)) !== true;
}

function resultAddress({ toolCallId, toolName }: Pick<GuardEvaluation, 'toolCallId' | 'toolName'>) {
  return JSON.stringify([toolName, toolCallId]);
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
