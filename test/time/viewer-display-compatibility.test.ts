import { expect, it, vi } from 'vitest';
import { validateCheckpoint } from '../../src/core/runCheckpoint.js';
import { fixture, input } from './fixtures/viewerDisplay.js';
import wire from './fixtures/viewer-display-pre-feature-wire.json';
import older from './fixtures/viewer-display-released-checkpoint.json';

it.each(['classic', 'dynamic', 'dynamic-grouped'] as const)(
  'keeps the feature-off %s wire intact except for draft suppression and the standing rule version',
  async (mode) => {
    let id = 0;
    const clocks = [
      vi.spyOn(Date, 'now').mockReturnValue(1794578400000),
      vi.spyOn(Math, 'random').mockReturnValue(0.125),
      vi.spyOn(performance, 'now').mockReturnValue(1234),
      vi
        .spyOn(globalThis.crypto, 'randomUUID')
        .mockImplementation(
          () =>
            `00000000-0000-4000-8000-${String(++id).padStart(12, '0')}` as ReturnType<
              Crypto['randomUUID']
            >,
        ),
      vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation((array) => {
        if (array instanceof Uint32Array) array.fill(17);
        return array;
      }),
    ];
    const f = fixture(mode);
    const events: unknown[] = [];
    f.agent.on('*', (event) => events.push(JSON.parse(JSON.stringify(event))));
    try {
      const answer = await f.agent.run(input());
      const actual = {
        requests: f.requests,
        calls: f.calls,
        answer,
        clock: f.agent.findings()?.filter((row) => row.kind === 'clock'),
        events,
      };
      await f.agent.shutdown();
      // Apply the two draft changes and the rule version on the expected side only.
      // The whole event order, metadata, requests and final answer stay pinned.
      const original = wire[mode];
      const expected = {
        ...original,
        events: original.events.map((event) => {
          if (event.type === 'agentfootprint.answer.assessed') {
            const { turn, iteration, ...rest } = event.payload;
            return { ...event, payload: { turn, iteration, ruleVersion: 2, ...rest } };
          }
          if (event.type === 'agentfootprint.agent.turn_end' && event.payload.answerAssessment) {
            return {
              ...event,
              payload: {
                ...event.payload,
                answerAssessment: { ruleVersion: 2, ...event.payload.answerAssessment },
              },
            };
          }
          if (event.type !== 'agentfootprint.stream.llm_end') return event;
          const { iteration, content, ...rest } = event.payload;
          expect(content).toBe(iteration === 1 ? '' : 'Done.');
          return { ...event, payload: { iteration, content: '', contentWithheld: true, ...rest } };
        }),
      };
      expect(JSON.stringify(actual)).toBe(JSON.stringify(expected));
    } finally {
      await f.agent.shutdown();
      for (const clock of clocks) clock.mockRestore();
    }
  },
);

it('reads and continues a checkpoint produced by the released reader', async () => {
  expect(() => validateCheckpoint(older)).not.toThrow();
  const f = fixture('dynamic', true, { resume: true });
  try {
    await f.agent.run({ ...input(), continueFrom: older });
    expect(f.calls).toEqual([]);
    expect(
      f.agent
        .findings()
        ?.filter((row) => row.kind === 'clock')
        .every((row) => !Object.hasOwn(row, 'display')),
    ).toBe(true);
    expect(JSON.stringify(f.requests)).not.toContain('viewer display:');
  } finally {
    await f.agent.shutdown();
  }
});
