import { flowChart, type FlowChart, type TypedScope } from 'footprintjs';
import type { FlowchartAsRunnerOptions } from './types.js';
import { readQuestion, type QuestionState } from './input/index.js';
import { answerMapper, returnAnswer } from './output/index.js';

/** A single native mount keeps the user's steps and any nested runners on one executor. */
export function runnerChart<State extends object>({
  id,
  name,
  flowchart,
  answer,
}: FlowchartAsRunnerOptions<State>): FlowChart {
  return flowChart<string, TypedScope<QuestionState>>('Read question', readQuestion, 'question')
    .addSubFlowChartNext('flowchart', flowchart, name, {
      inputMapper: (parent: QuestionState) => ({ message: parent.userMessage }),
      outputMapper: answerMapper(id, answer),
    })
    .addFunction('Return answer', returnAnswer(id), 'return-answer')
    .build();
}
