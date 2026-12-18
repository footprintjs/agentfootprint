import { describe, expect, it, vi } from 'vitest';
import { UnsupportedValuesError, type TimeClaimOptions } from '../../../../src/index.js';
import {
  day,
  hour,
  inclusiveDay,
  inclusiveHour,
  other,
  full,
  partial,
  unknown,
  claim,
  run,
} from './time-claim.fixture.js';

describe('interval scope through the public Agent', () => {
  for (const number of [true, false]) {
    it('does not retry a supported duration, numeral in question ' + number, async () => {
      const r = await run({ number, posture: 'rails', queried: inclusiveDay });
      expect(r.requests).toHaveLength(2);
      expect(r.answer).toContain(full);
      expect(r.events).toMatchObject([{ action: 'grounded', timeClaim: { status: 'supported' } }]);
    });
    it(
      'corrects an overclaim despite covered retention, numeral in question ' + number,
      async () => {
        const r = await run({ number, posture: 'rails' });
        expect(r.requests).toHaveLength(3);
        expect(r.execute).toHaveBeenCalledTimes(1);
        expect(r.requests[2].tools ?? []).toHaveLength(0);
        expect(r.events).toMatchObject([
          {
            action: 'revision-asked',
            unsupported: [],
            timeClaim: { status: 'overclaim', reason: 'read-too-short' },
          },
          {
            action: 'grounded',
            afterRevision: true,
            timeClaim: { status: 'supported', repair: 'repaired' },
          },
        ]);
        expect(r.tokens).not.toContain(full);
        expect(r.tokens).toBe(r.answer);
        expect(r.answer).toContain(partial);
        expect(r.answer).toContain('23:00');
        expect(r.assessment?.standing).toBe('not-sure');
        expect(r.reopened.timeScope).toEqual(r.events.map((e) => e.timeClaim));
        expect(r.assessment?.timeScope).toEqual(r.reopened.timeScope);
      },
    );
  }
  it('records and labels by default with no extra request', async () => {
    const r = await run();
    expect(r.events).toMatchObject([{ action: 'flagged', timeClaim: { status: 'overclaim' } }]);
    expect(r.answer).toContain(full);
    expect(r.answer).toContain('23:00');
    expect(r.requests).toHaveLength(2);
  });
  it('preserves a correctly scoped partial answer and shows the gap', async () => {
    const r = await run({ first: partial, posture: 'rails' });
    expect(r.answer).toContain(partial);
    expect(r.answer).toContain('23:00');
    expect(r.requests).toHaveLength(2);
    expect(r.events[0].timeClaim?.status).toBe('supported');
  });
  it.each(['guard', 'rails'] as const)(
    'does not loop or stream a rejected draft under %s',
    async (posture) => {
      const r = await run({ posture, second: full });
      expect(r.requests).toHaveLength(3);
      expect(r.events[1]).toMatchObject({
        action: posture === 'rails' ? 'refused' : 'flagged',
        timeClaim: { status: 'overclaim', repair: 'unresolved' },
      });
      if (posture === 'rails') {
        expect(r.answer).toBeInstanceOf(UnsupportedValuesError);
        expect(r.tokens).toBe('');
      } else {
        expect(r.answer).toContain('23:00');
        expect(r.tokens).toBe(r.answer);
      }
    },
  );
  it('does not spend a turn past the iteration budget', async () => {
    const r = await run({ posture: 'rails', max: 2 });
    expect(r.requests).toHaveLength(2);
    expect(r.answer).toBeInstanceOf(UnsupportedValuesError);
  });
  it('checks a different unit on an otherwise correct duration', async () => {
    const r = await run({
      queried: inclusiveDay,
      first: full + ' It was 999 kg.',
      second: full,
      posture: 'guard',
    });
    expect(r.events[0]).toMatchObject({
      action: 'revision-asked',
      unsupported: [{ value: '999' }],
      timeClaim: { status: 'supported' },
    });
    expect(r.events[1].timeClaim).not.toHaveProperty('repair');
    expect(r.execute).toHaveBeenCalledTimes(1);
    expect(r.requests).toHaveLength(3);
  });
  it('shares the correction with the quantity check', async () => {
    const r = await run({ posture: 'guard', first: full + ' It was 999 ms.' });
    expect(r.requests).toHaveLength(3);
    expect(r.events[0]).toMatchObject({
      unsupported: [{ value: '999' }],
      timeClaim: { status: 'overclaim' },
    });
  });
});

describe('scope limits, evidence identity and incomplete evidence', () => {
  it.each(['classic', 'dynamic-grouped'] as const)(
    'checks a %s run and holds tools off even for a requested call',
    async (mode) => {
      const r = await run({ mode, posture: 'guard', unsolicited: true });
      expect(r.requests).toHaveLength(3);
      expect(r.requests[2].tools ?? []).toHaveLength(0);
      expect(r.execute).toHaveBeenCalledTimes(1);
      expect(r.events[1].timeClaim?.repair).toBe('repaired');
    },
  );
  it.each([
    [inclusiveHour, 'partly-held'],
    [other, 'not-held'],
  ] as const)('records known retention limits %j', async (held, reason) => {
    const r = await run({ queried: inclusiveDay, held });
    expect(r.events[0].timeClaim).toMatchObject({ status: 'overclaim', reason });
    expect(r.answer).toContain('held');
  });
  it('a supported subset still explains the known retention gap', async () => {
    const r = await run({
      queried: inclusiveDay,
      held: inclusiveHour,
      first: partial,
      posture: 'rails',
    });
    expect(r.events[0].timeClaim?.status).toBe('supported');
    expect(r.answer).toContain('23:00');
    expect(r.requests).toHaveLength(2);
  });
  it('passes a single frozen binding to all three host functions without recording its private fields', async () => {
    const read = vi.fn(claim.read);
    const allowed = vi.fn(claim.allowed);
    const samples = vi.fn(
      (
        _call: Parameters<TimeClaimOptions['allowed']>[0],
        _binding: Parameters<TimeClaimOptions['allowed']>[1],
      ) => day,
    );
    const r = await run({
      posture: 'guard',
      opts: { subject: 'private-entity', allowed, read, samples },
    });
    const binding = read.mock.calls[0][1];
    expect(binding).toMatchObject({
      subject: 'private-entity',
      revision: 'r1',
      tool: 'read',
      id: 'reading',
    });
    expect(Object.isFrozen(binding)).toBe(true);
    expect(binding).not.toHaveProperty('read');
    expect(read.mock.calls[1][1]).toBe(binding);
    expect(samples.mock.calls[0][1]).toBe(binding);
    expect(allowed.mock.calls.every(([, b]) => b === binding)).toBe(true);
    expect(JSON.stringify([r.events, r.reopened.timeScope])).not.toContain('private-entity');
  });
  it('retains the authorized samples when the same draft is submitted twice', async () => {
    const samples = vi.fn().mockReturnValueOnce(hour).mockReturnValue(day);
    const r = await run({
      queried: inclusiveDay,
      posture: 'rails',
      opts: { samples },
      second: full,
    });
    expect(r.requests).toHaveLength(3);
    expect(r.answer).toBeInstanceOf(UnsupportedValuesError);
    expect(r.tokens).toBe('');
    expect(samples).toHaveBeenCalledTimes(1);
    expect(r.events).toMatchObject([
      { action: 'revision-asked', timeClaim: { reason: 'sample-gap' } },
      { action: 'refused', timeClaim: { reason: 'sample-gap', repair: 'unresolved' } },
    ]);
    expect(r.reopened.timeScope).toEqual(r.events.map((e) => e.timeClaim));
  });
  it('requires permission again before reusing samples', async () => {
    let current = true;
    const samples = vi.fn(() => hour);
    const r = await run({
      queried: inclusiveDay,
      posture: 'rails',
      opts: {
        samples,
        allowed: () => current,
        read: (text) => {
          if (text === partial) current = false;
          return claim.read(text, claim);
        },
      },
    });
    expect(samples).toHaveBeenCalledTimes(1);
    expect(r.events[1]).toMatchObject({
      action: 'flagged',
      unsupported: [],
      timeClaim: { reason: 'permission-denied', repair: 'unconfirmed' },
    });
    expect(r.answer).toContain(partial);
    expect(r.answer).not.toContain('2026-');
    expect(r.tokens).toBe(r.answer);
  });
  it('uses an independently declared sample interval when required', async () => {
    const r = await run({ queried: inclusiveDay, opts: { samples: () => hour }, posture: 'guard' });
    expect(r.events).toMatchObject([
      { timeClaim: { reason: 'sample-gap' } },
      { timeClaim: { status: 'supported', repair: 'repaired' } },
    ]);
    expect(r.answer).toContain('23:00');
  });
  it.each([
    ['absent period', { noPeriod: true }],
    ['dynamic undeclared period', { dynamic: true, noPeriod: true }],
    ['failed tool', { fail: true }],
    ['same ID twice', { duplicate: true }],
    ['samples unknown', { queried: inclusiveDay, opts: { samples: () => undefined } }],
    ['permission denied', { opts: { allowed: () => false } }],
    ['no claim projected', { first: 'The results lack context.' }],
  ] as const)('%s remains unassessed without a revision', async (_, opts) => {
    const r = await run({ ...opts, posture: 'rails' });
    expect(r.requests).toHaveLength(2);
    expect(r.events[0]).toMatchObject({
      action: 'flagged',
      unsupported: [],
      timeClaim: { status: 'not-checked' },
    });
    expect(r.reopened.standing).not.toBe('known');
    expect(r.reopened.timeScope).toEqual(r.assessment?.timeScope);
  });
  it('accepts a runtime provider with both public declaration layers', async () => {
    const r = await run({ dynamic: true, posture: 'guard' });
    expect(r.events).toMatchObject([
      { timeClaim: { reason: 'read-too-short' } },
      { timeClaim: { repair: 'repaired' } },
    ]);
  });
  it('credit is withheld for absence, an unrecognized rewrite and a caveat repeating the claim', async () => {
    const a = await run({ posture: 'guard', second: unknown });
    const b = await run({ posture: 'guard', second: 'The result is inconclusive.' });
    const c = await run({
      posture: 'guard',
      second: full + ' Note that some information is missing.',
    });
    expect([a, b].map((r) => r.events[1].action)).toEqual(['flagged', 'flagged']);
    expect([a, b, c].map((r) => r.events[1].timeClaim?.repair)).toEqual([
      'removed',
      'unconfirmed',
      'unresolved',
    ]);
  });
  it('does not expose the answer to the projector on a protected run', async () => {
    const read = vi.fn(claim.read);
    const r = await run({ number: true, withhold: true, opts: { read } });
    expect(read).not.toHaveBeenCalled();
    expect(r.requests).toHaveLength(2);
    expect(r.answer).not.toContain('23:00');
  });
  it('respects a withdrawn grant when a second draft would otherwise be supported', async () => {
    let current = true;
    const r = await run({
      posture: 'guard',
      opts: {
        read: (text) => {
          if (text === partial) current = false;
          return claim.read(text, claim);
        },
        allowed: () => current,
      },
    });
    expect(r.events[1].action).toBe('flagged');
    expect(r.events[1].timeClaim).toEqual({
      id: 'reading',
      status: 'not-checked',
      reason: 'permission-denied',
      repair: 'unconfirmed',
    });
    expect(r.answer).not.toContain('23:00');
  });
  it('leaves the ordinary caller unchanged', async () => {
    const r = await run({ number: true, plain: true, posture: 'rails' });
    expect(r.answer).toContain(full);
    expect(r.requests).toHaveLength(2);
    expect(r.events[0]).not.toHaveProperty('timeClaim');
    expect(r.reopened).not.toHaveProperty('timeScope');
  });
});
