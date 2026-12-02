import { listMounts } from 'footprintjs';
import { expect, it } from 'vitest';
import { llmRouter } from '../LlmRouter.js';

it('keeps the model call mounted and attributes the decision writes to Decide', async () => {
  const decision = { agentId: 'billing', message: 'Please review invoice 42', reason: 'invoice' };
  const { step } = llmRouter({
    provider: {
      name: 'scripted',
      async complete() {
        return {
          content: JSON.stringify(decision),
          toolCalls: [],
          usage: { input: 1, output: 1 },
          stopReason: 'stop',
        };
      },
    },
    model: 'stub',
    agents: [
      { id: 'billing', description: 'Invoices.' },
      { id: 'tech', description: 'Login.' },
    ],
  });
  expect(listMounts(step.getSpec())).toContainEqual(
    expect.objectContaining({ subflowId: 'sf-router-llm', entryStageId: 'client' }),
  );
  expect(await step.run('Check my invoice')).toEqual(decision);

  const writes = step
    .getLastSnapshot({ contextShapes: false })
    ?.commitLog.find((bundle) => bundle.runtimeStageId?.startsWith('decide#'))?.overwrite;
  expect(writes).toMatchObject({
    chosenAgentId: decision.agentId,
    agentInRoster: true,
    handoffMessage: decision.message,
    routingReason: decision.reason,
  });
});
