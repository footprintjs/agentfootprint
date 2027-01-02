import { describe, expect, it } from 'vitest';
import { MockProvider } from '../../../adapters/llm/MockProvider.js';
import { Agent } from '../../../core/Agent.js';
import { LLMCall } from '../../../core/LLMCall.js';
import type { Runner } from '../../../core/runner.js';
import { graph } from '../../../core-flow/Graph.js';
import { readOuterRun } from '../../../observe.js';
import { buildRecordingEnvelope, type RecordingEnvelope } from '../recordingEnvelope.js';
import { recordRun, type Recording } from '../recordRun.js';

function agent(reply = '24 December', redact = false) {
  return Agent.create({
    id: 'shop',
    name: 'Custom display name',
    provider: new MockProvider({ reply }),
    model: 'small',
    ...(redact && { redact: { keys: ['userPrompt', 'finalContent'] } }),
  })
    .system('Give a short answer')
    .build();
}

async function save(runner: Runner): Promise<RecordingEnvelope> {
  const capture = recordRun(runner);
  try {
    await runner.run({ message: 'When?' });
    return JSON.parse(JSON.stringify(buildRecordingEnvelope(capture, { run: { complete: true } })));
  } finally {
    capture.stop();
  }
}

const outcome = 'agentfootprint.runner.outcome';

describe('readOuterRun', () => {
  it('reads a saved Agent in both forms without changing a byte or inventing a display name', async () => {
    const saved = await save(agent());
    const bytes = JSON.stringify(saved);
    expect(saved.recording.events.some((e) => e.type === outcome)).toBe(false);
    const result = await readOuterRun(saved);
    expect(result).toMatchObject({
      schemaVersion: 1,
      status: 'completed',
      durationMs: expect.any(Number),
      question: 'When?',
      answer: '24 December',
      chart: {
        id: 'shop',
        version: saved.producer.agentfootprintVersion,
        digest: expect.stringMatching(/^[a-f0-9]{64}$/),
      },
      models: [{ at: '.', provider: 'mock', model: 'small' }],
    });
    expect(result?.chart).not.toHaveProperty('name');
    const bare = await readOuterRun(saved.recording);
    expect(bare?.chart).not.toHaveProperty('version');
    expect(bare?.chart.digest).toEqual(result?.chart.digest);
    expect(JSON.stringify(saved)).toBe(bytes);
  });

  it('reads the older direct Final address when the explicit owner marker is absent', async () => {
    const { recording } = await save(agent());
    const events = recording.events.map((event) =>
      event.type === 'agentfootprint.agent.turn_end'
        ? { ...event, meta: { ...event.meta, rootTurn: undefined } }
        : event,
    );
    expect((await readOuterRun({ ...recording, events }))?.answer).toBe('24 December');
  });

  it('does not assign a mounted Agent reply to a legacy graph', async () => {
    const result = await save(
      graph({ id: 'g', name: 'graph', nodes: [{ id: 'shop', runner: agent() }], edges: [] }),
    );
    const events = result.recording.events.filter((e) => e.type !== outcome);
    expect(events.some((e) => e.type === 'agentfootprint.agent.turn_end')).toBe(true);
    expect(await readOuterRun({ ...result.recording, events })).toBeUndefined();
  });

  it('distinguishes a protected result from literal placeholder text', async () => {
    const hidden = await readOuterRun(await save(agent('private note', true)));
    expect(hidden).toMatchObject({ status: 'completed', redacted: true });
    expect(hidden).toMatchObject({ question: '[REDACTED]', answer: '[REDACTED]' });
    expect(JSON.stringify(hidden)).not.toContain('private note');
    expect((await readOuterRun(await save(agent('REDACTED'))))?.answer).toBe('REDACTED');
  });

  it('refuses mixed runs and duplicate or unowned terminal evidence', async () => {
    const { recording } = await save(agent());
    const end = recording.events.find((e) => e.type === 'agentfootprint.agent.turn_end')!;
    const change = (replacement: typeof end): Recording => ({
      ...recording,
      events: recording.events.map((event) => (event === end ? replacement : event)),
    });
    expect(
      await readOuterRun({ ...recording, events: [...recording.events, end] }),
    ).toBeUndefined();
    expect(
      await readOuterRun(change({ ...end, meta: { ...end.meta, runId: 'different' } })),
    ).toBeUndefined();
    expect(
      await readOuterRun(change({ ...end, meta: { ...end.meta, mountedTurn: true } })),
    ).toBeUndefined();
    const rejected = change({
      ...end,
      payload: { ...end.payload, refused: { by: 'evidence-rails' } },
    });
    expect(await readOuterRun(rejected)).toMatchObject({ status: 'failed' });
    expect(await readOuterRun(rejected)).not.toHaveProperty('answer');
  });

  it('keeps one root result and refuses a contradictory or incomplete archive', async () => {
    const call = LLMCall.create({
      model: 'outer',
      provider: new MockProvider({ reply: 'final' }),
    }).build();
    const saved = await save(call);
    const { recording, run } = saved;
    const result = await readOuterRun(saved);
    expect(result).toMatchObject({ status: 'completed', question: 'When?', answer: 'final' });
    expect(await readOuterRun(recording)).toEqual(result);
    for (const patch of [
      { complete: false },
      { droppedEvents: 1 },
      { firstRetainedEventIndex: 1 },
      { runId: 'wrong' },
    ]) {
      expect(await readOuterRun({ ...saved, run: { ...run, ...patch } })).toBeUndefined();
    }
    const last = recording.events.find((e) => e.type === outcome)!;
    expect(
      await readOuterRun({ ...recording, events: [...recording.events, last] }),
    ).toBeUndefined();
    for (const patch of [
      { payload: { ...last.payload, schemaVersion: 2 } },
      { payload: { ...last.payload, durationMs: -1 } },
      { payload: { ...last.payload, noAnswer: 'not-text' } },
      { payload: { ...last.payload, ownAnswer: 'final' } },
      { meta: { ...last.meta, subflowPath: ['child'] } },
    ]) {
      const changed = { ...last, ...patch };
      const data = JSON.parse(JSON.stringify({ ...recording, events: [changed] }));
      expect(await readOuterRun(data)).toBeUndefined();
    }
  });
});
