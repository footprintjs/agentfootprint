import { describe, expect, it } from 'vitest';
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
      status: 'completed',
      question,
      answer: '24 December',
      chart: {
        id: 'workflow',
        name: 'Workflow',
        version: expect.any(String),
        digest: expect.stringMatching(/^[0-9a-f]{64}$/),
      },
      models: [{ model: 'writer' }, { model: 'reviewer' }],
    });
  });
  it('records the configured model for a single call and keeps the first question', async () => {
    const runner = call('only');
    const first = await outcome(runner);
    expect(first).toMatchObject({
      question,
      answer: '24 December',
      models: [{ provider: 'mock', model: 'only' }],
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
    expect(
      (await outcome(graph({ nodes: [{ id: 'n', runner: call('one') }], edges: [] }))).answer,
    ).toBe('24 December');
  });
  it('keeps the order of configured models, including repeated mounts', async () => {
    const small = call('small');
    const big = call('big');
    const result = await outcome(workflow(small, big, small));
    expect(result.models?.map((model) => model.model)).toEqual(['small', 'big', 'small']);
  });
  it('does not add an outcome to ordinary agents', async () => {
    const a = Agent.create({
      provider: mock({ reply: 'ok', thinkingMs: 0, chunkDelayMs: 0 }),
      model: 'm',
    }).build();
    expect((await saved(a)).some((e) => e.type === 'agentfootprint.runner.outcome')).toBe(false);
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
    expect(result.redacted).toBe(true);
    expect(JSON.stringify(result)).not.toContain('private');
    expect(JSON.stringify(result)).not.toContain(question);
  });
});
