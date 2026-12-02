import { flowChart, type FlowChart } from 'footprintjs';
import type { LLMCall } from '../../core/LLMCall.js';
import { parentRunIn, withParentRun } from '../../core/memberRun.js';
import { composedInput } from '../../core/messageFrom.js';
import type { RoutingDecision } from '../routing.js';
import { makeDecide } from './decide.js';
import { makeSeed } from './seed.js';
import type { EnterRouter, ParseDecision, RouterStepState } from './types.js';

export function buildRouterStepChart({
  llm,
  routerId,
  knownIds,
  record,
  parseDecision,
  enter,
}: {
  llm: LLMCall;
  routerId: string;
  knownIds: ReadonlySet<string>;
  record: (decision: RoutingDecision) => void;
  parseDecision: ParseDecision;
  enter: EnterRouter;
}): FlowChart {
  const seed = makeSeed(enter);
  const decide = makeDecide(routerId, knownIds, record, parseDecision);
  return flowChart<RouterStepState>('Seed', seed, 'seed', {
    description: 'Router: LLM routing decision',
  })
    .addSubFlowChartNext('sf-router-llm', llm.getSpec(), 'Router LLM', {
      inputMapper: (parent) =>
        withParentRun(
          parent.messageFrom === 'composed'
            ? composedInput(llm, { message: (parent.routerInput as string) ?? '' })
            : { message: (parent.routerInput as string) ?? '' },
          parentRunIn(parent),
          llm,
        ),
      outputMapper: (sfOutput) => ({
        rawDecision: typeof sfOutput === 'string' ? sfOutput : '',
      }),
    })
    .addFunction('Decide', decide, 'decide', 'Parse + validate the routing decision')
    .build();
}
