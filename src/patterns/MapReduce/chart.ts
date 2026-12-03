import { flowChart, type FlowChart, type TypedScope } from 'footprintjs';
import { parentRunIn, withParentRun } from '../../core/memberRun.js';
import type { Runner } from '../../core/runner.js';
import { unpackShard, type ShardState } from './unpackShard.js';

/** Build the existing wrapper around one shard's LLMCall. */
export function buildShardChart(
  shardIndex: number,
  inner: Runner<{ message: string }, string>,
  enterComposition: (scope: object, args: unknown) => void,
): FlowChart {
  // Build a wrapper chart that unpacks the shard and invokes the
  // inner chart. The inner LLMCall’s chart runs as a subflow whose
  // input is the extracted shard.
  const innerChart = inner.getSpec();

  return flowChart<ShardState>('Unpack', unpackShard(shardIndex, enterComposition), 'unpack', {
    description: 'Select the input shard for this branch and adopt the parent run.',
  })
    .addSubFlowChartNext('inner', innerChart, 'InnerCall', {
      inputMapper: (parent) =>
        withParentRun({ message: parent.shard ?? '' }, parentRunIn(parent), inner),
      outputMapper: (sfOutput) => ({
        result: typeof sfOutput === 'string' ? sfOutput : '',
      }),
    })
    .addFunction('Return', (scope: TypedScope<ShardState>) => scope.result, 'return')
    .build();
}
