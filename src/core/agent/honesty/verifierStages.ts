import { flowChart, type StructureRecorder, type TypedScope } from 'footprintjs';
import type { VerificationBinding } from '../../../answer-validation/verification/pin.js';
import { STAGE_IDS } from '../../../lib/conventions.js';
import type { AgentState } from '../types.js';

type Decision = { version: 1; slot: number; checkIndex: number | null };
type FinalScope = TypedScope<AgentState & { standVerifierDecision?: Decision }>;

const description = 'Locate the verifier decision in the admitted answer checks';
const assessment = "The answer's standing, folded from the run's committed record";

// Reading the final report is deliberate. A concurrent comparison can still lose
// access while a sibling is running. Neither its tentative result nor the host
// witness belongs in history. A missing decision never implies a successful check.
function decision(binding: VerificationBinding, slot: number) {
  return (scope: FinalScope): void => {
    const report = scope.answerValidation;
    const index = report?.schemaAccepted
      ? report.checks.findIndex((row) => row.id === binding.id && row.path === binding.path)
      : -1;
    scope.standVerifierDecision = { version: 1, slot, checkIndex: index < 0 ? null : index };
  };
}

/** Both builders share this path. The local cursor never crosses Final's output mapper. */
export function assessmentHead(
  bindings: readonly VerificationBinding[] | undefined,
  assess: (scope: TypedScope<AgentState>) => Promise<void>,
  recorders: { structureRecorders?: StructureRecorder[] },
) {
  if (!bindings?.length) {
    return flowChart<AgentState>('AssessAnswer', assess, STAGE_IDS.ASSESS_ANSWER, {
      ...recorders,
      description: assessment,
    });
  }
  const branch = flowChart<AgentState>('Verifier 1', decision(bindings[0], 1), 'stand-verifier-1', {
    ...recorders,
    description,
  });
  for (let slot = 2; slot <= bindings.length; slot++) {
    branch.addFunction(
      'Verifier ' + slot,
      decision(bindings[slot - 1], slot),
      'stand-verifier-' + slot,
      description,
    );
  }
  return branch.addFunction('AssessAnswer', assess, STAGE_IDS.ASSESS_ANSWER, assessment);
}
