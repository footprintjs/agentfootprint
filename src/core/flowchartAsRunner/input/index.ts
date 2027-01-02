import type { TypedScope } from 'footprintjs';
import { commitRunRedaction } from '../../agent/run/commitRunRedaction.js';
import type { AgentState } from '../../agent/types.js';
import { normalizeRunInput } from '../../runInput.js';

export interface QuestionState extends Pick<AgentState, 'runRedaction'> {
  userMessage: string;
}

/** A composition enters the chart directly. Check its input at the same door as a direct run. */
export function readQuestion(scope: TypedScope<QuestionState>): void {
  commitRunRedaction(scope);
  scope.userMessage = normalizeRunInput(scope.$getArgs(), 'flowchartAsRunner').message;
}
