import type { FlowChart, FlowchartCheckpoint } from 'footprintjs';
import { readsParentRun } from '../../core/memberRun.js';
import { readsMessageFromIfAny } from '../../core/messageFrom.js';
import type { LLMCall } from '../../core/LLMCall.js';
import type { RunnerPauseOutcome } from '../../core/pause.js';
import { requestOf } from '../../core/requestOfRun.js';
import type { RunOptions } from '../../core/runner.js';
import { RunnerBase, type RunnerCoreValues } from '../../core/RunnerBase.js';
import type { RunnerInvocation } from '../../core/runnerExecution.js';
import { normalizeRunInput } from '../../core/runInput.js';
import type { MemoryIdentity } from '../../memory/identity/types.js';
import { adoptMemberRedaction } from '../../redaction/declared.js';
import { requireRoutingDecision, type RoutingDecision } from '../routing.js';
import { buildRouterStepChart } from './chart.js';
import type { ParseDecision } from './types.js';

/**
 * One routing decision as a chart: `Seed → sf-router-llm → Decide`.
 *
 * The LLM call is a mounted `LLMCall` spec, so the router's turn shows up
 * in the trace exactly like every other LLM call (llm_start / llm_end /
 * cost), and the `Decide` stage's scope writes put the chosen id, the
 * hand-off message and the reason in the commit log.
 */
export class RouterStep extends RunnerBase<{ message: string }, RoutingDecision> {
  readonly id: string;
  readonly name: string;
  private readonly llm: LLMCall;
  private readonly routerId: string;
  private readonly knownIds: ReadonlySet<string>;
  private readonly record: (decision: RoutingDecision) => void;

  constructor(opts: {
    id: string;
    name: string;
    llm: LLMCall;
    knownIds: ReadonlySet<string>;
    record: (decision: RoutingDecision) => void;
    parseDecision: ParseDecision;
  }) {
    super();
    this.id = `${opts.id}-step`;
    this.name = opts.name;
    this.llm = opts.llm;
    this.routerId = opts.id;
    this.knownIds = opts.knownIds;
    this.record = opts.record;
    adoptMemberRedaction(this, [this.llm]);
    readsMessageFromIfAny(this, [this.llm]);
    readsParentRun(this);
    this.initChart(() => this.buildChart(opts.parseDecision), {
      runnerId: this.id,
      compositionPath: [`RouterStep:${this.id}`],
      initialize: () => ({}),
    });
  }

  async run(
    input: { message: string } | string,
    options?: RunOptions,
  ): Promise<RoutingDecision | RunnerPauseOutcome> {
    return this.runExecution().withRun(async (invocation) => {
      const request = requestOf(options, 'LlmRouter.run');
      const runInput = normalizeRunInput<{ message: string; identity?: MemoryIdentity }>(
        input,
        'LlmRouter.run',
      );
      this.prepareCompositionRun(invocation, runInput.identity, request, 'LlmRouter.run');
      const prepared = this.compositionRunSetup(invocation);
      const result = await invocation.execute(
        { kind: 'run', options: { ...options, input: { message: runInput.message } } },
        prepared.setup,
        prepared.binding,
      );
      return this.finalizeResult(invocation, result);
    });
  }

  async resume(
    checkpoint: FlowchartCheckpoint,
    input?: unknown,
    options?: RunOptions,
  ): Promise<RoutingDecision | RunnerPauseOutcome> {
    this.noteResumeTakenUp(checkpoint);
    return this.runExecution().withRun(async (invocation) => {
      const request = requestOf(options, 'LlmRouter.resume');
      this.prepareCompositionResume(invocation, checkpoint, request, 'LlmRouter.resume');
      const prepared = this.compositionRunSetup(
        invocation,
        this.emitPauseResume(checkpoint, input),
      );
      const result = await invocation.execute(
        { kind: 'resume', mode: 'fresh', checkpoint, input, options },
        prepared.setup,
        prepared.binding,
      );
      return this.finalizeResult(invocation, result);
    });
  }

  private finalizeResult(
    invocation: RunnerInvocation<RunnerCoreValues>,
    result: unknown,
  ): RoutingDecision | RunnerPauseOutcome {
    const paused = this.detectPause(invocation, result);
    if (paused) return paused;
    if (result instanceof Error) throw result;
    return requireRoutingDecision(result);
  }

  private buildChart(parseDecision: ParseDecision): FlowChart {
    return buildRouterStepChart({
      llm: this.llm,
      routerId: this.routerId,
      knownIds: this.knownIds,
      record: this.record,
      parseDecision,
      enter: (scope, args) => this.enterComposition(scope, args, 'llmRouter'),
    });
  }
}
