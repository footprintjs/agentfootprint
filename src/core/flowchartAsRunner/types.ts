import type { FlowChart, TypedScope } from 'footprintjs';

/** A version identifies the rule even when its steps and connections have not changed. */
export interface FlowchartAsRunnerOptions<State extends object> {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  /** A built chart. Its input is { message }. */
  readonly flowchart: FlowChart<unknown, TypedScope<State>>;
  /** Select the text to pass on, once the chart has completed. */
  readonly answer: (state: Readonly<State>) => string;
}
