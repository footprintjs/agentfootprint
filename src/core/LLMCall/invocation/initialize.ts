import type { TypedScope } from 'footprintjs';
import type { LLMCallState } from '../types.js';

// Inner seed initializes the per-call injection arrays AND the
// local cost counters that emitCostTick mutates inside callLLM.
// userMessage + iteration arrive via inputMapper from outer Client.
export function innerSeed(scope: TypedScope<LLMCallState>) {
  scope.systemPromptInjections = [];
  scope.messagesInjections = [];
  scope.cumTokensInput = 0;
  scope.cumTokensOutput = 0;
  scope.cumEstimatedUsd = 0;
  scope.costBudgetHit = false;
}
