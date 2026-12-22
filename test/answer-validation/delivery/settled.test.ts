import { describe, it, expect } from 'vitest';
import {
  Agent,
  defineTool,
  describedResult,
  isInputPause,
  type AnswerCheck,
} from '../../../src/index.js';
import { mock } from '../../../src/providers.js';
import { answerDelivery, type AnswerDeliveryOptions } from '../../../src/doors/observe.js';

const config: AnswerDeliveryOptions = {
  allowed: () => true,
  authorizeField: (field) => ({
    label: field === 'peak' ? 'peak latency' : 'CPU',
    unit: field === 'peak' ? ' ms' : '%',
    scoped: true,
  }),
};
const call = (name: string, args: Record<string, unknown> = {}) => ({
  toolCalls: [{ name, id: 'reading', args }],
});
async function chunks(iterable: AsyncIterable<string>) {
  const output: string[] = [];
  for await (const text of iterable) output.push(text);
  return output;
}
function readings(provisional = false, strict = false, mask?: string) {
  const draft = {
    peak: 535,
    cpu: { kind: 'unknown', reason: 'I tried the CPU service three times and timed out.' },
  };
  return Agent.create({
    ...(mask && { redact: { fields: { answerValidation: [mask] } } }),
    model: 'fixture',
    provider: mock({
      thinkingMs: 0,
      chunkDelayMs: 0,
      replies: [call('latency'), JSON.stringify(draft)],
    }),
  })
    .tool(
      defineTool({
        name: 'latency',
        description: 'Returns the latency peak',
        inputSchema: { type: 'object', properties: {} },
        execute: () =>
          describedResult({
            facts: [{ entity: 'array-a', peak: 535 }],
            provenance: { source: 'collector', measuredAt: '2026-11-13T12:00:00Z' },
          }),
      }),
    )
    .claims({
      peak: { entity: 'array-a', field: 'peak' },
      cpu: { entity: 'array-a', field: 'cpu' },
    })
    .outputSchema({ parse: (v) => v })
    .answerValidation({
      id: 'performance',
      version: '1',
      agentChecks: ['claims'],
      requestedFacts: {
        requestId: 'session-1',
        source: provisional ? 'model-proposed' : 'app',
        onGap: strict ? 'withhold' : 'label',
        items: [
          { origin: 'app', field: 'peak', checkId: 'latency', tool: 'latency' },
          { origin: 'app', field: 'cpu', checkId: 'cpu', tool: 'cpu' },
        ],
      },
      validate(value) {
        const checks: AnswerCheck[] = [
          {
            id: 'latency',
            path: '/peak',
            comparedWith: { call: 'reading', shows: 'support' },
            disposition: (value as { peak: number }).peak === 535 ? 'checked-pass' : 'checked-fail',
          },
          { id: 'cpu', path: '/cpu', disposition: 'not-applicable' },
        ];
        return { checks };
      },
    })
    .build();
}

describe('final answer delivery', () => {
  it.each([false, true])(
    'never attaches a raw explanation to a current result. Strict %s',
    async (strict) => {
      const agent = readings();
      try {
        const channel = answerDelivery(agent, () => agent.run('Peak latency and CPU?'), {
          ...config,
          ...(strict && { mode: 'strict' }),
        });
        const text = await chunks(channel.text());
        expect(await chunks(channel.text())).toEqual([]);
        expect(await channel.read()).toEqual({ kind: 'consumed' });
        if (strict) expect(text).toEqual([]);
        else {
          expect(text).toHaveLength(1);
          expect(text[0]).toContain('Human judgment required');
          expect(text[0]).toContain('535 ms');
          expect(text[0]).toContain('CPU');
          expect(text[0]).not.toMatch(/timed out|three times|reason/);
        }
      } finally {
        await agent.shutdown();
      }
    },
  );
  it.each([
    [true, false, 'ask'],
    [false, true, 'withheld'],
  ] as const)(
    'preserves provisional and strict host decisions %s %s',
    async (provisional, strict, kind) => {
      const agent = readings(provisional, strict);
      try {
        expect(
          await answerDelivery(agent, () => agent.run('Peak and CPU?'), config).read(),
        ).toEqual({ kind });
      } finally {
        await agent.shutdown();
      }
    },
  );
  it.each([72, 75])('holds both drafts during rails verification, last draft %s', async (final) => {
    const provider = mock({
      thinkingMs: 0,
      chunkDelayMs: 0,
      replies: [
        call('weather'),
        'The temperature is 75 degrees.',
        'The temperature is ' + final + ' degrees.',
      ],
    });
    const stream = provider.stream!.bind(provider);
    provider.stream = async function* (...args) {
      for await (const part of stream(...args)) {
        if (!part.content?.includes('75')) {
          yield part;
          continue;
        }
        const offset = part.content.indexOf('75') + 1;
        yield { ...part, content: part.content.slice(0, offset) };
        yield { ...part, content: part.content.slice(offset) };
      }
    };
    const agent = Agent.create({ model: 'fixture', provider })
      .tool(
        defineTool({
          name: 'weather',
          description: 'Returns temperature',
          inputSchema: { type: 'object', properties: {} },
          execute: () => ({ tempF: 72 }),
        }),
      )
      .namesAndNumbersFromEvidence({ posture: 'rails', minDigits: 2 })
      .build();
    const drafts: string[] = [];
    agent.on('agentfootprint.stream.token', (e) => {
      drafts.push(e.payload.content);
    });
    try {
      const channel = answerDelivery(agent, () => agent.run('What was the temperature?'), {
        allowed: () => true,
        reviewProse: () => true,
      });
      const observed = await chunks(channel.text());
      expect(drafts.join('')).not.toContain('75');
      if (final === 75) expect(drafts).toEqual([]);
      else expect(drafts.join('')).toContain('72 degrees');
      expect(observed.join('')).not.toContain('75');
      if (final === 75) expect(observed).toEqual([]);
      else expect(observed).toEqual([expect.stringContaining('72 degrees')]);
    } finally {
      await agent.shutdown();
    }
  });
  it('handles abort, permission withdrawal, rejection and duplicate consumers', async () => {
    const agent = readings();
    try {
      const controller = new AbortController();
      const aborted = answerDelivery(
        agent,
        async () => {
          controller.abort();
          return 'secret';
        },
        { ...config, signal: controller.signal },
      );
      expect(await aborted.read()).toEqual({ kind: 'cancelled' });
      let granted = true;
      const denied = answerDelivery(
        agent,
        async () => {
          granted = false;
          return 'secret';
        },
        { allowed: () => granted },
      );
      expect(await denied.read()).toEqual({ kind: 'withheld' });
      const error = answerDelivery(
        agent,
        () => Promise.reject(new Error('private message')),
        config,
      );
      expect(await Promise.all([error.read(), error.read()])).toEqual([
        { kind: 'withheld' },
        { kind: 'consumed' },
      ]);
      expect(
        await answerDelivery(agent, () => Promise.resolve('unverified'), config).read(),
      ).toEqual({ kind: 'withheld' });
      expect(() =>
        answerDelivery(agent, () => agent.run('test'), { ...config, mode: 'other' as 'strict' }),
      ).toThrow();
    } finally {
      await agent.shutdown();
    }
  });
  it('asks for the guessed station and only calls with the human answer on resume', async () => {
    const cities: unknown[] = [];
    const agent = Agent.create({
      model: 'mock',
      provider: mock({
        thinkingMs: 0,
        chunkDelayMs: 0,
        replies: [call('weather', { city: 'SF' }), 'The lookup is complete.'],
      }),
    })
      .tool(
        defineTool({
          name: 'weather',
          description: 'Lookup by city',
          effects: 'read',
          inputSchema: {
            type: 'object',
            required: ['city'],
            properties: { city: { type: 'string' } },
          },
          askOrAssume: { city: { ask: 'Which city?' } },
          execute: ({ city }) => {
            cities.push(city);
            return { city, tempF: 48 };
          },
        }),
      )
      .inputsLayer({ argumentSources: true })
      .build();
    try {
      const first = agent.run('Temperature?');
      expect(await answerDelivery(agent, () => first, config).read()).toEqual({ kind: 'ask' });
      const outcome = await first;
      if (!isInputPause(outcome)) throw new Error('Expected input');
      expect(cities).toEqual([]);
      const { requestId, fields } = outcome.awaitingInput;
      expect(fields[0].description).toBe('Which city?');
      const next = answerDelivery(
        agent,
        () =>
          agent.resume(outcome.checkpoint, { requestId, values: { [fields[0].id]: 'Chicago' } }),
        config,
      );
      await next.read();
      expect(cities).toEqual(['Chicago']);
    } finally {
      await agent.shutdown();
    }
  });
});

it.each(['checks.0.id', 'requestedFacts.items.1.lookup', 'candidateDigest'])(
  'withholds masked validation %s',
  async (mask) => {
    const agent = readings(false, false, mask);
    try {
      expect(
        await chunks(answerDelivery(agent, () => agent.run('Peak and CPU?'), config).text()),
      ).toEqual([]);
    } finally {
      await agent.shutdown();
    }
  },
);
it('checks a revoked grant immediately before yielding the final chunk', async () => {
  let allowed = true;
  const agent = readings();
  try {
    const delivery = answerDelivery(agent, () => agent.run('Peak and CPU?'), {
      allowed: () => allowed,
      authorizeField(field) {
        queueMicrotask(() => {
          allowed = false;
        });
        return config.authorizeField!(field);
      },
    });
    expect(await chunks(delivery.text())).toEqual([]);
  } finally {
    await agent.shutdown();
  }
});
it('never treats an unvalidated typed answer as prose', async () => {
  const draft = JSON.stringify({ rain: { kind: 'unknown', reason: 'The service timed out.' } });
  const agent = Agent.create({
    provider: mock({ reply: draft, thinkingMs: 0, chunkDelayMs: 0 }),
    model: 'mock',
  })
    .namesAndNumbersFromEvidence({ posture: 'rails', minDigits: 2 })
    .outputSchema({ parse: (v) => v })
    .build();
  try {
    const result = await answerDelivery(agent, () => agent.run('Rain?'), {
      ...config,
      reviewProse: () => true,
    }).read();
    expect(result).toEqual({ kind: 'withheld' });
  } finally {
    await agent.shutdown();
  }
});

const finalProse = 'The temperature is 72 degrees.';
function proseReading() {
  return Agent.create({
    model: 'fixture',
    provider: mock({ thinkingMs: 0, chunkDelayMs: 0, replies: [call('weather'), finalProse] }),
  })
    .tool(
      defineTool({
        name: 'weather',
        description: 'Returns temperature',
        inputSchema: { type: 'object', properties: {} },
        execute: () => ({ tempF: 72 }),
      }),
    )
    .namesAndNumbersFromEvidence({ posture: 'rails', minDigits: 2 })
    .build();
}

it('does not reissue an old answer or show a substituted result', async () => {
  const agent = proseReading();
  const options = { allowed: () => true, reviewProse: () => true };
  try {
    const changed = answerDelivery(
      agent,
      async () => {
        await agent.run('test');
        return 'substitute';
      },
      options,
    );
    expect(await changed.read()).toEqual({ kind: 'withheld' });
    expect(await answerDelivery(agent, async () => finalProse, options).read()).toEqual({
      kind: 'withheld',
    });
  } finally {
    await agent.shutdown();
  }
});

it.each(['read', 'text'] as const)(
  'rechecks field and prose access at the %s boundary',
  async (method) => {
    for (const typed of [false, true]) {
      const agent = typed ? readings() : proseReading();
      let permitted = true;
      const grant = () => {
        queueMicrotask(() => {
          permitted = false;
        });
        return permitted;
      };
      try {
        const handle = answerDelivery(agent, () => agent.run('Check.'), {
          allowed: () => true,
          authorizeField: (key) => (grant() ? config.authorizeField!(key) : undefined),
          reviewProse: grant,
        });
        if (method === 'read') expect(await handle.read()).toEqual({ kind: 'withheld' });
        else expect(await chunks(handle.text())).toEqual([]);
        expect(permitted).toBe(false);
      } finally {
        await agent.shutdown();
      }
    }
  },
);

it('binds the optional details to the same agent run even when a later answer has identical bytes', async () => {
  const agent = readings();
  const invoke = () => agent.run('Peak latency and CPU?');
  try {
    const channel = answerDelivery(agent, invoke, {
      ...config,
      whatWasChecked: { allow: () => true },
    });
    expect(channel.notes()).toBeUndefined();
    expect((await channel.read()).kind).toBe('review');
    expect(channel.notes()?.join(' ')).toMatch(/peak latency.*CPU/s);
    const saved = agent.checkpoint()!;
    const original = agent.checkpoint.bind(agent);
    agent.checkpoint = () => ({ ...saved, runId: saved.runId + '-different' });
    expect(channel.notes()).toBeUndefined();
    agent.checkpoint = original;
  } finally {
    await agent.shutdown();
  }
});
