import { flowChart, type FlowChart } from 'footprintjs';
import { ArrayMergeMode } from 'footprintjs/advanced';
import { SUBFLOW_IDS, STAGE_IDS, milestoneTagsFor } from '../../../lib/conventions.js';
import { buildSystemPromptSlot } from '../../slots/buildSystemPromptSlot.js';
import { buildMessagesSlot } from '../../slots/buildMessagesSlot.js';
import { buildThinkingSubflow } from '../../slots/buildThinkingSubflow.js';
import type { LLMCallState } from '../types.js';
import { createCallModel } from './callModel.js';
import { extractFinal } from './extractFinal.js';
import { innerSeed } from './initialize.js';
import type { CallChartOptions } from './options.js';

export function buildInvocationChart(options: CallChartOptions): FlowChart {
  const { provider, thinkingHandler, systemPromptValue } = options;
  // slot subflow builders. Each emits InjectionRecord[] + SlotComposition
  // through the convention scope keys; ContextRecorder observes and
  // dispatches context.* events. NO tools slot — LLMCall has no tools.
  // Per-slot budgets (8.11.0) — forwarded only where the consumer set one,
  // so an unset slot keeps its own default.
  const budget = options.contextBudget;
  const systemPromptSubflow = buildSystemPromptSlot({
    prompt: systemPromptValue,
    reason: 'LLMCall.system()',
    ...(budget?.systemPrompt !== undefined && { budgetCap: budget.systemPrompt }),
  });
  const messagesSubflow = buildMessagesSlot({
    ...(budget?.messages !== undefined && { budgetCap: budget.messages }),
  });

  // ─── Build the inner sf-llm-call subflow ────────────────────────
  let innerBuilder = flowChart<LLMCallState>('Initialize', innerSeed, STAGE_IDS.SEED, {
    description: 'LLMCall: invocation internals',
  })
    .addSubFlowChartNext(SUBFLOW_IDS.SYSTEM_PROMPT, systemPromptSubflow, 'System Prompt', {
      inputMapper: (parent) => ({
        userMessage: parent.userMessage as string | undefined,
        iteration: parent.iteration as number | undefined,
      }),
      outputMapper: (sfOutput) => ({ systemPromptInjections: sfOutput.systemPromptInjections }),
    })
    // Declared milestones (9.90.0): these slots are `addSubFlowChartNext`
    // mounts, so — unlike the Agent charts' selector branches — they CAN
    // carry the `slot` tag on their first commit bundle.
    .tag(...milestoneTagsFor(SUBFLOW_IDS.SYSTEM_PROMPT))
    .addSubFlowChartNext(SUBFLOW_IDS.MESSAGES, messagesSubflow, 'Messages', {
      inputMapper: (parent) => {
        // Wrap the single user message as a one-entry history for the
        // messages slot. Full conversation history arrives with Agent.
        const userMessage = parent.userMessage as string | undefined;
        return {
          messages: userMessage ? [{ role: 'user' as const, content: userMessage }] : [],
          iteration: parent.iteration as number | undefined,
        };
      },
      outputMapper: (sfOutput) => ({ messagesInjections: sfOutput.messagesInjections }),
    })
    .tag(...milestoneTagsFor(SUBFLOW_IDS.MESSAGES))
    .addFunction('CallLLM', createCallModel(options), STAGE_IDS.CALL_LLM, 'LLM invocation')
    // Declared milestone (9.90.0): the LLM turn.
    .tag(...milestoneTagsFor(STAGE_IDS.CALL_LLM));

  // Conditional sf-thinking — mounted only when a ThinkingHandler
  // resolved (declared by the provider, read in the constructor). Same
  // build-time conditional pattern Agent uses (buildAgentChart.ts).
  if (thinkingHandler) {
    innerBuilder = innerBuilder.addSubFlowChartNext(
      SUBFLOW_IDS.THINKING,
      buildThinkingSubflow(thinkingHandler, provider.name),
      'NormalizeThinking',
      {
        inputMapper: (parent) => ({
          rawThinking: parent.rawThinking as unknown,
          iteration: parent.iteration as number | undefined,
        }),
        outputMapper: (sfOutput) => ({ thinkingBlocks: sfOutput.thinkingBlocks }),
        // Replace not concatenate — fresh thinking per iteration.
        arrayMerge: ArrayMergeMode.Replace,
      },
    );
  }

  return innerBuilder
    .addFunction('ExtractFinal', extractFinal, STAGE_IDS.EXTRACT_FINAL, 'Final response ready')
    .build();
}
