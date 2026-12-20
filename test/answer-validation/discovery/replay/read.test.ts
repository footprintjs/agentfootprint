import { describe, it, expect } from 'vitest';
import { run, walk } from './fixture.js';

describe('reopen native discovery', () => {
  it.each([
    ['direct', 1, 'found'],
    ['recovered', 2, 'found'],
    ['denied', 1, 'unknown'],
    ['transient', 2, 'found'],
    ['empty', 1, 'unknown'],
    ['unplanned', 0, 'unknown'],
  ] as const)(
    'follows %s from the delivered result to the initial binding',
    async (mode, count, answer) => {
      const { reader, calls } = await run(mode);
      const steps = await walk(reader);
      expect(steps[0].facts).toEqual({ answer });
      expect(steps.some((s) => s.stage === 'bind')).toBe(true);
      expect(steps.some((s) => s.parents.some((p) => p.kind === 'control'))).toBe(true);
      expect(steps.filter((s) => s.stage === 'read')).toHaveLength(count);
      expect(JSON.stringify(steps)).not.toContain('private');
      expect(await walk(reader)).toEqual(steps);
      expect(calls()).toBe(count);
    },
  );
});

it.each([
  ['identity', 'ambiguous-identity'],
  ['stale', 'stale-reading'],
  ['conflict', 'conflicting-evidence'],
  ['failed', 'read-failed'],
  ['invalid-counts', 'unmeasured'],
] as const)('explains %s without exposing unsupported quantities', async (mode, reason) => {
  const { reader } = await run(mode);
  const steps = await walk(reader);
  expect(steps.find((s) => s.stage === 'read')?.facts).not.toHaveProperty('matches');
  expect(steps.find((s) => s.stage === 'verify')?.facts).toEqual({ verdict: 'unknown', reason });
});

it('shows the incomplete coverage gap without claiming absence', async () => {
  const { reader } = await run('incomplete');
  const steps = await walk(reader);
  expect(steps.find((s) => s.stage === 'verify')?.facts).toEqual({
    verdict: 'unknown',
    reason: 'incomplete-coverage',
  });
});

it('marks an unsuccessful dispatch and never makes up a result identity', async () => {
  const { reader, calls, report } = await run('dispatch-stop');
  const steps = await walk(reader);
  expect(steps.find((s) => s.stage === 'read')?.facts).toEqual({
    didRead: false,
    stop: 'read-error',
    dispatchAttempted: true,
    receiptAccepted: false,
    execution: 'unknown',
  });
  expect(report.reads).toBe(1);
  expect(calls()).toBe(1);
  expect(steps[0].facts.answer).toBe('unknown');
  expect(reader.pin.references).toEqual([]);
  expect(JSON.stringify(steps)).not.toContain('private');
});
