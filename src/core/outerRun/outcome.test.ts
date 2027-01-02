import { describe, expect, it } from 'vitest';
import { defineTool } from '../../tools/tools.js';
import { readOuterRun } from '../../observe.js';
import { Parallel } from '../../core-flow/Parallel.js';
import { Loop } from '../../core-flow/Loop.js';
import { Sequence } from '../../core-flow/Sequence.js';
import { Agent } from '../Agent.js';
import { LLMCall } from '../LLMCall.js';
import { graph } from '../../core-flow/Graph.js';
import { workflow } from '../../core-flow/Workflow.js';
import { mock } from '../../doors/providers.js';
import { recordRun } from '../../recorders/observability/recordRun.js';
import { buildRecordingEnvelope } from '../../recorders/observability/recordingEnvelope.js';
import { conversationRedaction } from '../../redaction/conversation.js';
import type { RunnerOutcomePayload } from '../../events/types.js';

const question = 'When did you send it?';
function call(model: string, reply = '24 December') {
  return LLMCall.create({ provider: mock({ reply, thinkingMs: 0, chunkDelayMs: 0 }), model })
    .system('Shop')
    .build();
}

async function saved(runner: Parameters<typeof recordRun>[0]) {
  const recorder = recordRun(runner);
  try {
    await runner.run({ message: question });
    return JSON.parse(JSON.stringify(buildRecordingEnvelope(recorder, { run: { complete: true } })))
      .recording.events as { type: string; payload: RunnerOutcomePayload }[];
  } finally {
    recorder.stop();
  }
}
async function outcome(runner: Parameters<typeof recordRun>[0]) {
  const events = (await saved(runner)).filter((e) => e.type === 'agentfootprint.runner.outcome');
  expect(events).toHaveLength(1);
  return events[0]!.payload;
}

describe('outer execution evidence', () => {
  it('records one configuration and the delivered answer across a mixed workflow', async () => {
    const a = Agent.create({
      provider: mock({ reply: 'draft', thinkingMs: 0, chunkDelayMs: 0 }),
      model: 'writer',
    })
      .system('Draft')
      .build();
    const record = await outcome(workflow(a, call('reviewer')));
    expect(record).toMatchObject({
      schemaVersion: 1,
      durationMs: expect.any(Number),
      status: 'completed',
      question,
      answer: '24 December',
      chart: {
        id: 'workflow',
        name: 'Workflow',
        version: expect.any(String),
        digestOf: 'agentfootprint.chart-structure.v1',
        digest: expect.stringMatching(/^[0-9a-f]{64}$/),
      },
      models: [
        { at: 'step-1', model: 'writer' },
        { at: 'step-2', model: 'reviewer' },
      ],
    });
  });
  it('records the configured model for a single call and keeps the first question', async () => {
    const runner = call('only');
    const first = await outcome(runner);
    expect(first).toMatchObject({
      question,
      answer: '24 December',
      models: [{ at: '.', provider: 'mock', model: 'only' }],
    });
    expect((await outcome(runner)).chart).toEqual(first.chart);
  });
  it('keeps graph edges distinct even if the same nodes execute in the same levels', async () => {
    const wire = (from: string) =>
      graph({
        id: 'g',
        name: 'Test',
        nodes: ['a', 'b', 'c'].map((id) => ({ id, runner: call(id) })),
        edges: [{ from, to: 'c' }],
      });
    const first = await outcome(wire('a'));
    expect(first.chart.digest).toBeTruthy();
    expect(first.chart.digest).toBe((await outcome(wire('a'))).chart.digest);
    expect(first.chart.digest).not.toBe((await outcome(wire('b'))).chart.digest);
    expect(first.answer).toBeUndefined();
    expect(first.noAnswer).toBe('several-ends');
    expect(
      (await outcome(graph({ nodes: [{ id: 'n', runner: call('one') }], edges: [] }))).answer,
    ).toBe('24 December');
  });
  it('keeps the order of configured models, including repeated mounts', async () => {
    const small = call('small');
    const big = call('big');
    const result = await outcome(workflow(small, big, small));
    expect(result.models?.map(({ at, model }) => [at, model])).toEqual([
      ['step-1', 'small'],
      ['step-2', 'big'],
      ['step-3', 'small'],
    ]);
    const nested = await outcome(
      graph({ nodes: [{ id: 'n', runner: workflow(big, small) }], edges: [] }),
    );
    expect(nested.models?.map(({ at }) => at)).toEqual(['n/step-1', 'n/step-2']);
  });
  it.each(['workflow', 'graph', 'loop', 'sequence'])(
    'keeps the actual final prose before a %s note',
    async (kind) => {
      const prose = 'My heading\n\n---\n\nThere are 4242 open orders.';
      const agent = Agent.create({
        model: 'writer',
        provider: mock({
          thinkingMs: 0,
          chunkDelayMs: 0,
          replies: [
            { content: '', toolCalls: [{ id: 'c1', name: 'lookup', args: {} }] },
            prose + '  ',
          ],
        }),
      })
        .tool(
          defineTool({
            name: 'lookup',
            description: 'Orders',
            inputSchema: { type: 'object', properties: {} },
            execute: async () => 'orders: 12 open',
          }),
        )
        .namesAndNumbersFromEvidence({ posture: 'assist' })
        .answerLayer({ standingLine: true })
        .build();
      const runner =
        kind === 'workflow'
          ? workflow(call('one'), agent)
          : kind === 'sequence'
          ? Sequence.create().step('member', agent).build()
          : kind === 'loop'
          ? Loop.create().repeat(agent).times(1).build()
          : graph({ nodes: [{ id: 'shop', runner: agent }], edges: [] });
      const recorder = recordRun(runner);
      try {
        const delivered = await runner.run({ message: 'How many orders?' });
        const record = await readOuterRun(JSON.parse(JSON.stringify(recorder.toRecording())));
        expect(record?.answer).toBe(
          typeof delivered === 'string'
            ? delivered
            : 'shop' in delivered
            ? delivered.shop
            : undefined,
        );
        expect(record?.answer?.length).toBeGreaterThan(prose.length);
        expect(record?.ownAnswer).toBe(prose);
      } finally {
        recorder.stop();
        await runner.shutdown();
      }
    },
  );
  it('keeps a separator inside an unmodified answer', async () => {
    const reply = 'a\n\n---\n\nb';
    const record = await outcome(workflow(call('one'), call('two', reply)));
    expect(record.answer).toBe(reply);
    expect(record).not.toHaveProperty('ownAnswer');
  });
  it('keeps branch and final synthesis models in execution order at every mount', async () => {
    const make = (model: string) =>
      Parallel.create()
        .branch('one', call('small'))
        .branch('two', call('big'))
        .mergeWithLLM({
          provider: mock({ reply: 'chosen', thinkingMs: 0, chunkDelayMs: 0 }),
          model,
          prompt: 'Choose',
        })
        .build();
    const first = await outcome(make('judge'));
    expect(first.models).toMatchObject([
      { at: 'one', model: 'small' },
      { at: 'two', model: 'big' },
      { at: 'merge', provider: 'mock', model: 'judge' },
    ]);
    const second = await outcome(workflow(call('before'), make('other')));
    expect(second.models?.at(-1)).toMatchObject({ at: 'step-2/merge', model: 'other' });
    expect(second.answer).toBe('chosen');
  });

  it('does not turn protected graphs with several ends into hidden text answers', async () => {
    const agent = Agent.create({
      provider: mock({ reply: 'hidden', thinkingMs: 0, chunkDelayMs: 0 }),
      model: 'secret',
      redact: conversationRedaction(),
    }).build();
    const runner = graph({
      nodes: [
        { id: 'a', runner: agent },
        { id: 'b', runner: call('two') },
      ],
      edges: [],
    });
    const recorder = recordRun(runner);
    try {
      await runner.run({ message: question });
      const recording = recorder.toRecording();
      const payload = recording.events.find(
        (e) => e.type === 'agentfootprint.runner.outcome',
      )?.payload;
      for (const result of [payload, await readOuterRun(recording)]) {
        expect(result).toMatchObject({
          redacted: true,
          status: 'completed',
          noAnswer: 'several-ends',
        });
        expect(result).not.toHaveProperty('answer');
        expect(JSON.stringify(result)).not.toContain('secret');
      }
    } finally {
      recorder.stop();
      await runner.shutdown();
    }
  });

  it('records why a non-text result cannot be scored', async () => {
    const runner = Parallel.create()
      .branch('one', call('one'))
      .branch('two', call('two'))
      .mergeWithFn(() => '  ')
      .build();
    const result = await outcome(runner);
    expect(result).toMatchObject({ status: 'completed', noAnswer: 'not-text' });
    expect(result).not.toHaveProperty('answer');
  });
  it('does not add an outcome to ordinary agents', async () => {
    const a = Agent.create({
      provider: mock({ reply: 'ok', thinkingMs: 0, chunkDelayMs: 0 }),
      model: 'm',
    }).build();
    expect((await saved(a)).some((e) => e.type === 'agentfootprint.runner.outcome')).toBe(false);
  });
  it('keeps a protected non-text completion separate from a hidden answer', async () => {
    const agent = Agent.create({
      provider: mock({ reply: 'private', thinkingMs: 0, chunkDelayMs: 0 }),
      model: 'private',
      redact: conversationRedaction(),
    }).build();
    const result = await outcome(
      Parallel.create()
        .branch('one', agent)
        .branch('two', call('two'))
        .mergeWithFn(() => ' ')
        .build(),
    );
    expect(result).toMatchObject({ redacted: true, noAnswer: 'not-text' });
    expect(result).not.toHaveProperty('answer');
  });

  it('does not copy protected questions, answers or models to new fields', async () => {
    const a = Agent.create({
      provider: mock({ reply: 'private reply', thinkingMs: 0, chunkDelayMs: 0 }),
      model: 'private model',
      redact: conversationRedaction(),
    })
      .system('x')
      .build();
    const result = await outcome(workflow(call('private call'), a));
    expect(result).toMatchObject({ redacted: true, question: '[REDACTED]', answer: '[REDACTED]' });
    expect(JSON.stringify(result)).not.toContain('private');
    expect(JSON.stringify(result)).not.toContain(question);
  });
});
