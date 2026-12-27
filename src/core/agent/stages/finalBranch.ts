import type { FlowChart, TypedScope } from 'footprintjs';
import type { AgentChartDeps } from '../chartContract.js';
import { startFinalBranch } from '../honesty/mounts.js';
import { mountAgentMemoryWrites } from '../memoryWrites.js';
import type { AgentState } from '../types.js';
import { breakFinalStage, breakFinalWithValidationStage } from './breakFinal.js';
import { prepareFinalFor } from './prepareFinal.js';

/**
 * The Final branch, for both chart builders. Split so memory-write subflows can mount BETWEEN setting finalContent and
 * breaking the ReAct loop: PrepareFinal captures the turn payload, BreakFinal terminates the loop.
 *
 * Same stage id, same position for PrepareFinal — only the body differs, and only for an agent that asked for its
 * limits (or its standing) to travel. See `prepareFinal.ts` · `prepareFinalFor`, and `honesty/mounts.ts` ·
 * `startFinalBranch`, which puts the answer layer's stage first when it is armed.
 *
 * A mounted agent whose turn misses a sign-in hands over no answer (`missingSignIn.ts` · `endsWithoutAnswer`). That is
 * asked in the last stage, because every answer leaves here, and the turn's memory is written as for any other turn.
 */
export function buildFinalBranch(deps: AgentChartDeps): FlowChart {
  const breakFinal =
    deps.hasAnswerValidation === true ? breakFinalWithValidationStage : breakFinalStage;
  const branch = startFinalBranch(deps.answerLayer, prepareFinalFor(deps), deps.structureRecorders);
  return mountAgentMemoryWrites(branch, deps)
    .addFunction(
      'BreakFinal',
      (scope: TypedScope<AgentState>) => {
        if (!deps.endsWithoutAnswer(scope)) return breakFinal(scope);
        scope.$break('a sign-in is missing');
        return undefined;
      },
      'break-final',
      'Terminate the ReAct loop',
    )
    .build();
}
