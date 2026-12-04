import { expect, it } from 'vitest';
import { Agent, defineTool } from '../../../src/index.js';
import { mock } from '../../../src/llm-providers.js';

it('preserves the released restricted progress projection for application fields', async () => {
  const progress: unknown[] = [];
  const tool = defineTool({
    name: 'measure',
    description: 'Reports an ordinary application update.',
    execute: (_args, ctx) => {
      ctx.progress({
        count: 1,
        innerOccurrence: 101,
        innerOccurrenceReceipt: 102,
        ordinal: 103,
        artifactReads: 104,
      });
      return 'ok';
    },
  });
  const agent = Agent.create({
    model: 'mock',
    provider: mock({
      replies: [{ toolCalls: [{ id: 'p', name: 'measure', args: {} }] }, { content: 'done' }],
    }),
    redact: { keys: ['privateField'] },
  })
    .tool(tool)
    .build();
  agent.on('agentfootprint.stream.tool_progress', (event) => progress.push(event.payload.payload));
  try {
    await agent.run({ message: 'Report progress.' });
    expect(progress).toEqual([{ count: 1, '[REDACTED]': '[REDACTED]' }]);
  } finally {
    await agent.shutdown();
  }
});
