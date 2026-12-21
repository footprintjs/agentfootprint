import { expect, it } from 'vitest';
import { UnsupportedValuesError } from '../../../../src/index.js';
import { first, guarded, message, note, setup, tool, wire } from './disputeFixture.js';

const followUp = 'What count did you find?';
const supported = { content: 'The count is 72.' };

for (const mode of ['dynamic', 'dynamic-grouped'] as const) {
  for (const serve of ['ledger-only', 'ledger-and-facts'] as const) {
    it.each(['assist', 'guard', 'rails'] as const)(
      mode + ' ' + serve + ' retains a terminal %s flag when no repair ran',
      async (posture) => {
        const run = setup(first, mode, serve, posture, undefined, false, false, 3);
        const answer = run.agent.run({ message });
        if (posture === 'rails') await expect(answer).rejects.toThrow(UnsupportedValuesError);
        else await expect(answer).resolves.toContain('75');
        expect(run.requests).toHaveLength(3);
        expect(run.agent.unsupportedValues()?.revised).toBe(false);
        const next = setup([supported], mode, serve);
        await next.agent.run({
          message: followUp,
          continueFrom: JSON.parse(JSON.stringify(run.agent.checkpoint())),
        });
        guarded(wire(next.requests[0]!));
      },
    );

    it.each(['guard', 'rails'] as const)(
      mode + ' ' + serve + ' omits a different value rejected on the final %s draft',
      async (posture) => {
        const previous = [
          {
            toolCallId: 'read',
            standing: 'fact',
            assertions: [note('count', 76), note('state', 'ready')],
          },
        ];
        const run = setup(
          [...first, tool('repair', 'confirm', { previous }), { content: 'The count is 76.' }],
          mode,
          serve,
          posture,
        );
        const answer = run.agent.run({ message });
        if (posture === 'rails') await expect(answer).rejects.toThrow(UnsupportedValuesError);
        else await expect(answer).resolves.toContain('76');
        const saved = JSON.parse(JSON.stringify(run.agent.checkpoint()));
        expect(JSON.stringify(saved.findingsLedger)).toContain('"value":76');
        const next = setup([{ content: 'The count is 77.' }, supported], mode, serve, posture);
        await expect(next.agent.run({ message: followUp, continueFrom: saved })).resolves.toBe(
          supported.content,
        );
        expect(next.requests).toHaveLength(2);
        for (const req of next.requests) {
          expect(wire(req)).not.toContain('"value":76');
          guarded(wire(req));
        }
      },
    );
  }
}

it('uses the final check for a new observation made during repair and permits a later supported value', async () => {
  const previous = [{ toolCallId: 'repair', standing: 'fact', assertions: [note('capacity', 76)] }];
  const report = { content: 'The capacity is 76.' };
  const run = setup(
    [...first, tool('repair', 'confirm'), tool('inspect', 'detail', { previous }), report],
    'dynamic',
    'ledger-only',
    'guard',
  );
  await expect(run.agent.run({ message })).resolves.toContain('Not sure');
  expect(JSON.stringify(run.agent.checkpoint().findingsLedger)).toContain('"value":76');
  const next = setup(
    [
      tool('fresh', 'confirm'),
      tool('again', 'detail', { previous: [{ ...previous[0], toolCallId: 'fresh' }] }),
      report,
    ],
    'dynamic-grouped',
    'ledger-and-facts',
    'rails',
    { capacity: 76 },
  );
  await expect(
    next.agent.run({
      message: followUp,
      continueFrom: JSON.parse(JSON.stringify(run.agent.checkpoint())),
    }),
  ).resolves.toBe(report.content);
  expect(wire(next.requests[0]!)).not.toContain('"value":76');
  expect(wire(next.requests[0]!)).not.toContain('"value":75');
  expect(wire(next.requests[0]!)).toContain('"value":"ready"');
  expect(wire(next.requests[2]!)).toContain('"value":76');
});
