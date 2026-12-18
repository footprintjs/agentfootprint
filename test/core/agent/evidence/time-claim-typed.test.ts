import { describe, expect, it, vi } from 'vitest';
import { AnswerValidationError, UnsupportedValuesError } from '../../../../src/index.js';
import { day, hour, inclusiveDay, full, run } from './time-claim.fixture.js';

describe('typed intervals are data beside the answer', () => {
  const first = JSON.stringify({ scope: 'all' });
  const second = JSON.stringify({ scope: 'last' });
  const opts = {
    read: (text: string) => (text === first ? day : text === second ? hour : undefined),
  };
  it.each(['shape', 'pass'] as const)(
    'corrects using the schema and preserves the separate %s result',
    async (typed) => {
      const r = await run({ posture: 'guard', first, second, opts, typed });
      expect(r.answer).toEqual({ scope: 'last' });
      expect(r.tokens).toBe(second);
      expect(r.reopened.timeScope?.at(-1)?.line).toContain('23:00');
      expect(r.reopened.timeScope?.at(-1)?.repair).toBe('repaired');
      if (typed === 'pass') expect(r.report?.status).toBe('passed');
    },
  );
  it('a separate validator pass cannot certify the temporal overclaim', async () => {
    const r = await run({ first, opts, typed: 'pass' });
    expect(r.answer).toEqual({ scope: 'all' });
    expect(r.report?.status).toBe('passed');
    expect(r.reopened.standing).toBe('not-sure');
    expect(r.reopened.timeScope?.[0].status).toBe('overclaim');
  });
  it('an independent veto still withholds a corrected claim and its tokens', async () => {
    const r = await run({ posture: 'guard', first, second, opts, typed: 'veto' });
    expect(r.answer).toBeInstanceOf(AnswerValidationError);
    expect(r.tokens).toBe('');
    expect(r.report?.status).toBe('failed');
  });
});

describe('the canonical answer is judged before release', () => {
  const short = JSON.stringify({ scope: 'hour' }),
    long = JSON.stringify({ scope: 'day' });
  const opts = {
    read: (text: string) => (text === long ? day : text === short ? hour : undefined),
  };
  it.each(['shape', 'observe', 'pass'] as const)(
    'a transforming %s schema cannot widen a claim after the check',
    async (typed) => {
      const transform = vi.fn(() => ({ scope: 'day' }));
      const r = await run({
        first: short,
        second: short,
        posture: 'rails',
        typed,
        transform,
        opts,
      });
      expect(r.answer).toBeInstanceOf(UnsupportedValuesError);
      expect(r.tokens).toBe('');
      expect(transform).toHaveBeenCalledTimes(2);
      expect(r.reopened.timeScope).toMatchObject([
        { status: 'overclaim' },
        { status: 'overclaim', repair: 'unresolved' },
      ]);
    },
  );
  it.each([true, false])(
    'never credits a sample repair undone by the parser, raw=%j',
    async (raw) => {
      const r = await run({
        first: long,
        second: short,
        posture: 'rails',
        typed: 'pass',
        raw,
        queried: inclusiveDay,
        transform: () => ({ scope: 'day' }),
        opts: { ...opts, samples: () => hour },
      });
      expect(r.answer).toBeInstanceOf(UnsupportedValuesError);
      expect(r.tokens).toBe('');
      expect(r.reopened.timeScope?.at(-1)?.repair).toBe('unresolved');
    },
  );
  it.each(['shape', 'pass'] as const)(
    'a stateful %s parser is applied once per candidate',
    async (typed) => {
      const transform = vi
        .fn()
        .mockReturnValueOnce({ scope: 'hour' })
        .mockReturnValue({ scope: 'day' });
      const r = await run({ first: long, posture: 'rails', typed, transform, opts });
      expect(r.answer).toEqual({ scope: 'hour' });
      expect(r.tokens).toBe(short);
      expect(transform).toHaveBeenCalledTimes(1);
      expect(r.reopened.timeScope?.[0]?.status).toBe('supported');
    },
  );
  it.each(['shape', 'observe', 'pass'] as const)(
    'withholds an invalid %s revision at both entry points',
    async (typed) => {
      for (const raw of [false, true]) {
        const transform = vi
          .fn()
          .mockReturnValueOnce({ scope: 'day' })
          .mockImplementation(() => {
            throw Error('Invalid shape');
          });
        const r = await run({
          first: long,
          second: long,
          raw,
          typed,
          posture: 'rails',
          opts,
          transform,
          retries: 2,
        });
        expect(r.requests).toHaveLength(3);
        expect(r.tokens).toBe('');
        expect(r.answer).toBeInstanceOf(UnsupportedValuesError);
        expect(r.events).toMatchObject([
          { action: 'revision-asked' },
          {
            action: 'refused',
            unsupported: [],
            timeClaim: { reason: 'schema-rejected', status: 'not-checked', repair: 'unconfirmed' },
          },
        ]);
        expect(r.reopened.timeScope).toEqual(r.events.map((e) => e.timeClaim));
      }
    },
  );
  it.each([false, true])(
    'withholds a malformed revision even after the single retry, raw=%j',
    async (raw) => {
      const r = await run({
        first: long,
        second: full,
        typed: 'shape',
        raw,
        posture: 'rails',
        opts,
        retries: 2,
      });
      expect(r.requests).toHaveLength(3);
      expect(r.tokens).toBe('');
      expect(r.answer).toBeInstanceOf(UnsupportedValuesError);
      expect(r.events.at(-1)?.timeClaim?.reason).toBe('schema-rejected');
      expect(r.reopened.reasons.map((row) => row.reason)).not.toContain('value-survived-revision');
      expect(r.reopened.reasons.map((row) => row.reason)).toContain('claim-unsettled');
    },
  );
  it.each(['-0', '9007199254740993', '125.00000000000000001', '1e-9999'])(
    'refuses lossy JSON number %s before it can borrow support',
    async (count) => {
      const first = '{"scope":"hour","count":' + count + '}';
      const read = vi.fn(() => hour);
      const r = await run({
        first,
        typed: 'shape',
        raw: true,
        posture: 'rails',
        opts: { read },
        prompt: 'A full day for 9007199254740992 items?',
      });
      expect(r.tokens).toBe('');
      expect(r.answer).toBeInstanceOf(UnsupportedValuesError);
      expect(r.requests).toHaveLength(2);
      expect(read).not.toHaveBeenCalled();
      expect(r.events[0]).toMatchObject({
        action: 'refused',
        timeClaim: { reason: 'schema-rejected' },
      });
    },
  );
  it('accepts equivalent decimal spellings in the JSON number check', async () => {
    const r = await run({
      first: '{"scope":"hour","count":1.2500e+2}',
      typed: 'shape',
      posture: 'rails',
      opts: { read: () => hour },
    });
    expect(r.answer).toEqual({ scope: 'hour', count: 125 });
    expect(r.events[0].action).toBe('grounded');
    expect(r.requests).toHaveLength(2);
  });
  it('schema repair also spends the time correction and keeps tools off', async () => {
    const r = await run({
      first: 'invalid',
      second: long,
      typed: 'shape',
      posture: 'rails',
      opts,
      retries: 2,
      unsolicited: true,
    });
    expect(r.requests).toHaveLength(3);
    expect(r.requests[2].tools ?? []).toHaveLength(0);
    expect(r.execute).toHaveBeenCalledTimes(1);
    expect(r.tokens).toBe('');
    expect(r.answer).toBeInstanceOf(UnsupportedValuesError);
  });
  it('refuses to build without the native settlement owner', async () => {
    await expect(run({ disable: true })).rejects.toThrow(/timeClaim.*answerLayer/);
  });
});
