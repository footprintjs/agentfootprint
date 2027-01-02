import { expect, it } from 'vitest';
import { flowChart } from 'footprintjs';
import { flowchartAsRunner, workflow, type LLMCall, type Runner } from '../../src/index.js';

interface State {
  message: string;
  answer: string;
  score: number;
}

const flowchart = flowChart<State>(
  'Score',
  (scope) => {
    scope.score = scope.message.length;
    scope.answer = String(scope.score);
  },
  'score',
).build();

const options = { id: 'mine', name: 'Mine', version: '1.0.0', flowchart };
const mine = flowchartAsRunner({ ...options, answer: (state) => state.answer });
const textRunner: Runner<{ message: string }, string> = mine;
export const compose = (call: LLMCall) => workflow(mine, call);

// @ts-expect-error the selector sees the chart's own fields
flowchartAsRunner({ ...options, answer: (state) => state.misspelled });
// @ts-expect-error only text is an answer
flowchartAsRunner({ ...options, answer: (state) => state.score });

it('infers the state of the built chart and delivers text', async () => {
  expect(await textRunner.run({ message: 'order' })).toBe('5');
});
