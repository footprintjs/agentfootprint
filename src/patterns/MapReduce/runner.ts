import type { FlowChart } from 'footprintjs';
import { readsParentRun } from '../../core/memberRun.js';
import { RunnerBase } from '../../core/RunnerBase.js';
import type { Runner, RunOptions } from '../../core/runner.js';
import { adoptMemberRedaction } from '../../redaction/declared.js';
import { buildShardChart } from './chart.js';

/**
 * Runner that extracts shard `i` from the packed message and runs the
 * wrapped LLMCall with just that shard.
 */
export class ShardBranchRunner extends RunnerBase<{ message: string }, string> {
  readonly name: string;
  readonly id: string;
  private readonly shardIndex: number;
  private readonly inner: Runner<{ message: string }, string>;

  constructor(shardIndex: number, inner: Runner<{ message: string }, string>) {
    super();
    this.shardIndex = shardIndex;
    this.inner = inner;
    this.id = `shard-branch-${shardIndex}`;
    this.name = `Shard ${shardIndex}`;
    // The wrapped runner's redaction policy travels with the shard, so the
    // `Parallel` that fans the shards out covers it (`src/redaction/declared.ts`).
    adoptMemberRedaction(this, [inner]);
    // It hands the run it serves on to the wrapped runner (`core/memberRun.ts`).
    readsParentRun(this);
    this.initChart(() => this.buildChart(), {
      runnerId: this.id,
      compositionPath: [`MapReduce:${this.id}`],
      initialize: () => ({}),
    });
  }

  private buildChart(): FlowChart {
    return buildShardChart(this.shardIndex, this.inner, (scope, args) => {
      this.enterComposition(scope, args, 'mapReduce shard');
    });
  }

  async run(input: { message: string }, options?: RunOptions): Promise<string> {
    return this.runExecution().withRun(async (invocation) => {
      this.prepareCompositionRun(invocation, undefined, undefined, 'mapReduce shard');
      const prepared = this.compositionRunSetup(invocation);
      const result = await invocation.execute(
        { kind: 'run', options: { ...options, input: { message: input.message } } },
        prepared.setup,
        prepared.binding,
      );
      if (typeof result === 'string') return result;
      throw new Error('ShardBranch: unexpected result shape');
    });
  }

  async resume(): Promise<string> {
    throw new Error('ShardBranch does not support pause/resume');
  }
}
