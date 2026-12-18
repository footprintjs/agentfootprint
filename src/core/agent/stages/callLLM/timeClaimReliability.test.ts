import { expect, it, vi } from 'vitest';
import { Agent } from '../../../Agent.js';
import { mock } from '../../../../adapters/llm/MockProvider.js';
import { defineTool } from '../../../../tools/tools.js';
import { describedResult } from '../../../../semantics/described.js';
import { ReliabilityFailFastError } from '../../../../reliability/types.js';

const day = { from: '2026-12-17T00:00:00Z', to: '2026-12-18T00:00:00Z' };
const hour = { from: '2026-12-17T23:00:00Z', to: day.to };
const input = { message: 'What was the reading for the day?', time: { now: day.to, window: day } };
const measure = defineTool({
  name: 'measure',
  description: 'Read the latency',
  inputSchema: {
    type: 'object',
    properties: { start: { type: 'integer' }, end: { type: 'integer' } },
  },
  askOrAssume: { start: { ask: 'From?' }, end: { ask: 'Until?' } },
  period: {
    forms: [
      {
        kind: 'bounds',
        from: { argument: 'start', as: 'epoch-ms' },
        to: { argument: 'end', as: 'epoch-ms', edge: 'exclusive' },
      },
    ],
  },
  execute: () =>
    describedResult({
      facts: [{ entity: 'Lab', latency: 125 }],
      provenance: { source: 'meter', measuredAt: day.to },
      period: {
        queried: { from: hour.from, to: '2026-12-17T23:59:59.999Z' },
        held: { from: day.from, to: '2026-12-17T23:59:59.999Z' },
      },
    }),
});

function fixture() {
  const provider = mock({
    chunkDelayMs: 0,
    replies: [
      { toolCalls: [{ name: 'measure', id: 'one', args: {} }] },
      '{"period":"hour"}',
      '{"period":"hour"}',
    ],
  });
  const stream = vi.spyOn(provider, 'stream');
  const parse = vi.fn(() => ({ period: 'day' })).mockReturnValueOnce({ period: 'hour' });
  const builder = Agent.create({ provider, model: 'mock' })
    .tool(measure)
    .time({ zone: 'UTC' })
    .namesAndNumbersFromEvidence({
      posture: 'rails',
      timeClaim: {
        id: 'reading',
        tool: 'measure',
        subject: 'Lab',
        metric: 'latency',
        unit: 'ms',
        aggregation: 'mean',
        revision: 'r1',
        allowed: ({ toolCallId }) => toolCallId === 'one',
        read: (text) => (JSON.parse(text).period === 'hour' ? hour : day),
      },
    })
    .outputSchema({ parse });
  return { builder, parse, stream };
}

it.each([false, true])(
  'reliability leaves the time claim parser to Route (validation %s)',
  async (validate) => {
    const { builder, parse, stream } = fixture();
    if (validate)
      builder.answerValidation({
        id: 'policy',
        version: '1',
        mode: 'observe',
        validate: () => ({ checks: [{ id: 'valid', disposition: 'checked-pass' }] }),
      });
    const agent = builder.reliability({}).build();
    try {
      await expect(agent.runTyped(input)).resolves.toEqual({ period: 'hour' });
      expect(parse).toHaveBeenCalledTimes(1);
      expect(stream).toHaveBeenCalledTimes(2);
      expect((await agent.assessment())?.timeScope).toMatchObject([
        { status: 'supported', claimed: hour },
      ]);
    } finally {
      await agent.shutdown();
    }
  },
);

it('retains provider retries without parsing failed attempts', async () => {
  const { builder, parse, stream } = fixture();
  stream.mockImplementationOnce(() => {
    throw Object.assign(new Error('Unavailable'), { status: 503 });
  });
  const agent = builder
    .reliability({
      postDecide: [
        {
          when: (s) => s.errorKind === '5xx-transient' && s.attempt < 2,
          then: 'retry',
          kind: 'transient-retry',
        },
      ],
    })
    .build();
  try {
    await expect(agent.runTyped(input)).resolves.toEqual({ period: 'hour' });
    expect(stream).toHaveBeenCalledTimes(3);
    expect(parse).toHaveBeenCalledTimes(1);
  } finally {
    await agent.shutdown();
  }
});

it('retains reliability pre-check refusal before the provider or parser runs', async () => {
  const { builder, parse, stream } = fixture();
  const agent = builder
    .reliability({
      preCheck: [{ when: () => true, then: 'fail-fast', kind: 'budget' }],
    })
    .build();
  try {
    await expect(agent.runTyped(input)).rejects.toBeInstanceOf(ReliabilityFailFastError);
    expect(stream).not.toHaveBeenCalled();
    expect(parse).not.toHaveBeenCalled();
  } finally {
    await agent.shutdown();
  }
});
