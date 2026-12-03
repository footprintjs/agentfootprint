import { flowChart, type FlowChart, type TypedScope } from 'footprintjs';
import { SUBFLOW_IDS, STAGE_IDS, milestoneTagsFor } from '../../lib/conventions.js';
import { interventionRecordOf } from '../providerIntervention.js';
import { buildInvocationChart } from './invocation/chart.js';
import type { CallChartOptions } from './invocation/options.js';
import type { LLMCallState, LLMCallInput } from './types.js';

export function buildCallChart(options: CallChartOptions): FlowChart {
  // ─── Outer Client stage ─────────────────────────────────────────
  // First visit: receives args, sets userMessage on outer scope.
  // Second visit (post-loop): scope.answer has been populated by the
  // inner subflow's outputMapper. `$break` terminates the loop AND
  // returns scope.answer as the chart's TraversalResult.
  //
  // Returning the answer here is load-bearing for composition: when
  // LLMCall is mounted inside Sequence/Parallel/Conditional, the
  // parent's outputMapper reads `sfOutput` which IS the subflow's
  // TraversalResult (footprintjs convention). Without the return,
  // parent.current ends up as '' and downstream steps see no input.
  //
  // Cost counters live exclusively in the inner subflow's scope —
  // they don't need to cross the boundary because LLMCall is
  // one-shot. Threading them via inputMapper would seal them as
  // readonly input on the inner side (footprintjs convention) and
  // break `emitCostTick`'s scope writes.
  const client = (scope: TypedScope<LLMCallState>): string | undefined => {
    if (scope.answer !== undefined) {
      scope.$break('LLMCall: one-shot complete');
      return scope.answer;
    }
    const args = scope.$getArgs<LLMCallInput>();
    scope.userMessage = args.message;
    scope.iteration = 1;
    return undefined;
  };

  const innerSubflow = buildInvocationChart(options);

  // ─── Outer chart: Client → sf-llm-call → loopTo(client) ─────────
  // Description prefix `LLMCall:` is a taxonomy marker — consumers
  // distinguish LLMCall subflows from Agent subflows (`Agent:`) via
  // this prefix. Only Agent subflows surface as "agent boundaries"
  // in Lens; LLMCall is a primitive invocation, not an agent.
  //
  // Untyped <string, TypedScope<LLMCallState>> overload is used so
  // Client's `string | undefined` return is accepted — the chart's
  // TraversalResult is the answer string, which downstream
  // compositions (Sequence/Parallel/Conditional) read via
  // outputMapper's `sfOutput` parameter.
  return (
    flowChart<string, TypedScope<LLMCallState>>('Client', client, STAGE_IDS.CLIENT, {
      ...(options.structureRecorders !== undefined && {
        structureRecorders: [...options.structureRecorders],
      }),
      description: 'LLMCall: one-shot',
    })
      .addSubFlowChartNext(SUBFLOW_IDS.LLM_CALL, innerSubflow, 'LLM', {
        inputMapper: (parent) => ({
          userMessage: parent.userMessage as string | undefined,
          iteration: parent.iteration as number | undefined,
        }),
        outputMapper: (sfOutput) => ({
          answer: sfOutput.answer,
          ...interventionRecordOf(sfOutput),
        }),
        propagateBreak: true,
      })
      // Declared milestone (9.90.0): the mount is the iteration boundary on the
      // outer log — one turn per LLMCall run.
      .tag(...milestoneTagsFor(SUBFLOW_IDS.LLM_CALL))
      .loopTo(STAGE_IDS.CLIENT)
      .build()
  );
}
