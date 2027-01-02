import { flowChart } from 'footprintjs';
import { describe, expect, it, vi } from 'vitest';
import { flowchartAsRunner, isPaused } from '../../index.js';
import { buildRecordingEnvelope, recordRun, readOuterRun } from '../../observe.js';

type State = { message: string; draft: string };
const identity = { id: 'shop', name: 'Look up the refund', version: 'v2' };
const message = 'Which day?';

describe('saved flowchart outcome', () => {
  it('withholds the selected answer when a stage marks its source private', async () => {
    const flowchart = flowChart<State>(
      'Protect',
      (scope) => {
        scope.$setValue('draft', 'secret answer', true);
      },
      'protected',
    ).build();
    const mine = flowchartAsRunner({ ...identity, flowchart, answer: (state) => state.draft });
    const recorder = recordRun(mine);
    try {
      expect(await mine.run({ message })).toBe('secret answer');
      const saved = recorder.toRecording();
      const outcome = saved.events.find((e) => e.type === 'agentfootprint.runner.outcome');
      expect(outcome?.payload).toMatchObject({ status: 'completed', redacted: true });
      expect(JSON.stringify(outcome)).not.toContain('secret answer');
      expect(await readOuterRun(saved)).toMatchObject({ redacted: true, answer: '[REDACTED]' });
    } finally {
      recorder.stop();
      await mine.shutdown();
    }
  });

  async function capture(step: string) {
    const flowchart = flowChart<State>(
      'Look up',
      (scope) => {
        scope.draft = scope.message + ' Friday';
      },
      step,
    ).build();
    const mine = flowchartAsRunner({ ...identity, flowchart, answer: (state) => state.draft });
    const recorder = recordRun(mine);
    try {
      await mine.run({ message });
      return await readOuterRun(JSON.parse(JSON.stringify(recorder.toRecording())));
    } finally {
      recorder.stop();
      await mine.shutdown();
    }
  }

  it('binds the answer to the declared version and the actual steps', async () => {
    const result = await capture('lookup');
    expect(result).toMatchObject({
      question: message,
      answer: 'Which day? Friday',
      models: [],
      status: 'completed',
      chart: { ...identity, digest: expect.stringMatching(/^[0-9a-f]{64}$/) },
    });
    expect((await capture('lookup'))?.chart).toEqual(result?.chart);
    expect((await capture('search'))?.chart.digest).not.toBe(result?.chart.digest);
  });

  it.each(['throw', 'missing answer'])(
    'records a failure for %s without a draft',
    async (reason) => {
      const flowchart = flowChart<State>(
        'Lookup',
        (scope) => {
          scope.draft = 'discard';
          if (reason === 'throw') throw new Error('no note');
        },
        'lookup',
      ).build();
      const mine = flowchartAsRunner({ ...identity, flowchart, answer: () => '' });
      const recorder = recordRun(mine);
      try {
        await expect(mine.run({ message })).rejects.toThrow();
        const saved = await readOuterRun(recorder.toRecording());
        expect(saved).toMatchObject({
          status: 'failed',
          durationMs: expect.any(Number),
          question: message,
          chart: identity,
        });
        expect(saved).not.toHaveProperty('answer');
      } finally {
        recorder.stop();
        await mine.shutdown();
      }
    },
  );

  it('keeps a pause distinct from the completed answer after resume', async () => {
    const flowchart = flowChart<State>(
      'Lookup',
      (scope) => {
        scope.draft = 'pending';
      },
      'lookup',
    )
      .addPausableFunction(
        'Day',
        {
          execute: () => ({ question: 'Day?' }),
          resume: (scope, day) => {
            scope.draft = String(day);
          },
        },
        'day',
      )
      .build();
    const mine = flowchartAsRunner({ ...identity, flowchart, answer: (state) => state.draft });
    const recorder = recordRun(mine);
    try {
      const result = await mine.run({ message });
      if (!isPaused(result)) throw new Error('Expected a pause');
      const paused = await readOuterRun(
        buildRecordingEnvelope(recorder, { run: { complete: false } }),
      );
      expect(paused).toMatchObject({
        status: 'paused',
        durationMs: expect.any(Number),
        question: message,
      });
      expect(paused).not.toHaveProperty('answer');
      recorder.stop();
      const continuation = recordRun(mine);
      const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 86400000);
      try {
        await mine.resume(result.checkpoint, 'Friday');
        expect(
          await readOuterRun(buildRecordingEnvelope(continuation, { run: { complete: true } })),
        ).toMatchObject({
          status: 'completed',
          durationMs: 0,
          question: message,
          answer: 'Friday',
        });
      } finally {
        clock.mockRestore();
        continuation.stop();
      }
    } finally {
      recorder.stop();
      await mine.shutdown();
    }
  });
});
