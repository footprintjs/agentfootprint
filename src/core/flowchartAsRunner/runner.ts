import type { FlowchartCheckpoint } from 'footprintjs';
import type { FlowchartAsRunnerOptions } from './types.js';
import { declareSetup } from '../outerRun.js';
import type { RunnerPauseOutcome } from '../pause.js';
import { requestOf } from '../requestOfRun.js';
import { normalizeRunInput } from '../runInput.js';
import type { RunOptions } from '../runner.js';
import { RunnerBase, type RunnerCoreValues } from '../RunnerBase.js';
import type { RunnerInvocation } from '../runnerExecution.js';
import { runnerChart } from './chart.js';
import { requireAnswer } from './output/index.js';

type Input = { readonly message: string };
type Result = string | RunnerPauseOutcome;

/** The chart owns the answer. This boundary owns only execution and resumption. */
export class FlowchartRunner<State extends object> extends RunnerBase<Input, string> {
  readonly id: string;
  readonly name: string;
  readonly version: string;

  constructor(options: FlowchartAsRunnerOptions<State>) {
    super();
    this.id = options.id;
    this.name = options.name;
    this.version = options.version;
    declareSetup(this, { custom: true, version: this.version });
    this.initChart(() => runnerChart(options), {
      runnerId: this.id,
      compositionPath: [`FlowchartRunner:${this.id}`],
      initialize: () => ({}),
    });
  }

  async run(input: Input | string, options?: RunOptions): Promise<Result> {
    return this.runExecution().withRun(async (invocation) => {
      requestOf(options, 'flowchartAsRunner.run');
      const { message } = normalizeRunInput<Input>(input, 'flowchartAsRunner.run');
      const prepared = this.compositionRunSetup(invocation);
      const result = await invocation.execute(
        { kind: 'run', options: { ...options, input: { message } } },
        prepared.setup,
        prepared.binding,
      );
      return this.finish(invocation, result);
    });
  }

  async resume(
    checkpoint: FlowchartCheckpoint,
    input?: unknown,
    options?: RunOptions,
  ): Promise<Result> {
    this.noteResumeTakenUp(checkpoint);
    return this.runExecution().withRun(async (invocation) => {
      const request = requestOf(options, 'flowchartAsRunner.resume');
      this.prepareCompositionResume(invocation, checkpoint, request, 'flowchartAsRunner.resume');
      const prepared = this.compositionRunSetup(
        invocation,
        this.emitPauseResume(checkpoint, input),
      );
      const result = await invocation.execute(
        { kind: 'resume', mode: 'fresh', checkpoint, input, options },
        prepared.setup,
        prepared.binding,
      );
      return this.finish(invocation, result);
    });
  }

  private finish(invocation: RunnerInvocation<RunnerCoreValues>, result: unknown): Result {
    const pause = this.detectPause(invocation, result);
    if (pause) return pause;
    if (result instanceof Error) throw result;
    return requireAnswer(this.id, result);
  }
}
