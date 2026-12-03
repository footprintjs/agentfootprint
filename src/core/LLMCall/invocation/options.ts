import type { PricingTable } from '../../../provider-contract/types.js';
import type { ThinkingHandler } from '../../../thinking/types.js';
import type { ResolvedCostBudget } from '../../cost.js';
import type { LLMCallOptions } from '../types.js';

export interface CallChartOptions {
  readonly provider: LLMCallOptions['provider'];
  readonly model: string;
  readonly temperature?: number;
  readonly maxTokens?: number;
  readonly systemPromptValue: string;
  readonly pricingTable?: PricingTable;
  readonly costBudget?: ResolvedCostBudget;
  readonly thinkingHandler?: ThinkingHandler;
  readonly recordReceiptValue: boolean;
  readonly contextBudget?: LLMCallOptions['contextBudget'];
  readonly recordSystemPromptValue: boolean;
  readonly structureRecorders?: LLMCallOptions['structureRecorders'];
  readonly runIdOf: (scope: unknown) => string;
}
