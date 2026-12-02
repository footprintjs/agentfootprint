import { describe, expect, it } from 'vitest';
import { convertExact, convertForTool, convertWidened } from '../../doors/time.js';
import { readBack } from '../convert.js';
import { formIssue, parsesUnderForm, type PeriodForm } from '../periodForm.js';

const ctx = { now: '2026-11-13T21:00:00Z', zone: 'UTC', granularityMs: 60_000 };
const aligned = { from: '2026-11-13T18:00:00Z', to: '2026-11-13T18:45:00Z' };
const offGrid = { from: '2026-11-13T18:00:00.000500Z', to: '2026-11-13T18:45:00.000250Z' };
const form = (
  resolution: 's' | 'ms' | 'us' | 'ns',
  edge: 'inclusive' | 'exclusive' = 'inclusive',
) =>
  ({
    kind: 'bounds',
    from: { argument: 'start', as: 'iso', resolution },
    to: { argument: 'end', as: 'iso', resolution, edge },
  } satisfies PeriodForm);

describe('declared bound resolution at the time door', () => {
  it.each([
    ['s', '18:44:59Z', 0],
    ['ms', '18:44:59.999Z', 3],
    ['us', '18:44:59.999999Z', 6],
    ['ns', '18:44:59.999999999Z', 9],
  ] as const)(
    'writes and reads the %s inclusive cutoff through the same tick',
    (unit, end, digits) => {
      const selected = form(unit);
      const start =
        digits === 0 ? aligned.from : aligned.from.replace('Z', '.' + '0'.repeat(digits) + 'Z');
      const values = { start, end: '2026-11-13T' + end };
      expect(formIssue(selected)).toBeUndefined();
      expect(convertForTool({ range: aligned }, [selected], undefined, ctx)).toEqual({
        conversion: { form: 0, values },
      });
      const wire = /T\d{2}:\d{2}:\d{2}(?:\.(\d+))?Z$/;
      expect([values.start, values.end].map((value) => wire.exec(value)?.[1]?.length ?? 0)).toEqual(
        [digits, digits],
      );
      expect(readBack(values, selected, ctx)).toEqual(aligned);
    },
  );

  it('widening reads its actual wire and rejects a millisecond expansion past the cap', () => {
    const ms = form('ms');
    expect(convertExact({ range: offGrid }, [ms], ctx)).toBeUndefined();
    expect(convertExact({ range: aligned }, [{ ...ms, maxRange: '44m' }], ctx)).toBeUndefined();
    expect(convertWidened({ range: offGrid }, [{ ...ms, maxRange: '45m' }], ctx)).toBeUndefined();

    const cover = convertForTool({ range: offGrid }, [ms], { maxRange: '46m' }, ctx);
    const values = { start: '2026-11-13T18:00:00.000Z', end: '2026-11-13T18:45:00.000Z' };
    const sent = { from: aligned.from, to: '2026-11-13T18:45:00.001Z' };
    expect(cover).toEqual({
      conversion: {
        form: 0,
        values,
        rounded: true,
        sent,
        extra: [
          { from: aligned.from, to: '2026-11-13T18:00:00.0005Z' },
          { from: '2026-11-13T18:45:00.00025Z', to: sent.to },
        ],
      },
    });
    expect(readBack(values, ms, ctx)).toEqual(sent);
    expect(convertForTool({ range: offGrid }, [ms], { maxRange: '45m' }, ctx)).toEqual({
      refused: 'no-form-holds',
    });
    expect(convertForTool({ range: aligned }, [ms], { maxRange: '45m' }, ctx)).toEqual({
      conversion: { form: 0, values: { start: values.start, end: '2026-11-13T18:44:59.999Z' } },
    });
    expect(
      convertForTool({ range: offGrid }, [ms, form('us', 'exclusive')], { maxRange: '45m' }, ctx),
    ).toEqual({
      conversion: { form: 1, values: { start: offGrid.from, end: offGrid.to } },
    });
    expect(
      convertForTool({ range: offGrid }, [{ ...ms, maxRange: '46m' }], { maxRange: '45m' }, ctx),
    ).toEqual(cover);
  });

  it('uses the member resolution for both mixed directions and the declared grid for shorter spellings', () => {
    const us = form('us');
    const mixed = { ...us, from: { argument: 'start', as: 'epoch-ms' } } satisfies PeriodForm;
    const values = { start: Date.parse(aligned.from), end: '2026-11-13T18:44:59.999999Z' };
    expect(convertExact({ range: aligned }, [mixed], ctx)).toEqual({ form: 0, values });
    expect(readBack(values, mixed, ctx)).toEqual(aligned);
    const mixedOther = {
      ...us,
      to: { argument: 'end', as: 'iso', edge: 'inclusive' },
    } satisfies PeriodForm;
    expect(
      readBack({ start: offGrid.from, end: '2026-11-13T18:44:59.999Z' }, mixedOther, ctx),
    ).toEqual({ from: '2026-11-13T18:00:00.0005Z', to: aligned.to });
    expect(readBack({ start: aligned.from, end: '2026-11-13T18:44:59Z' }, us, ctx)).toEqual({
      from: aligned.from,
      to: '2026-11-13T18:44:59.000001Z',
    });
    expect(
      readBack({ ...values, end: '2026-11-13T18:44:59.9999990Z' }, mixed, ctx),
    ).toBeUndefined();
  });

  it('uses the same declared codec for joined ISO and object wall bounds', () => {
    const joined = {
      kind: 'joined',
      argument: 'period',
      as: 'iso',
      joiner: '/',
      resolution: 'us',
    } satisfies PeriodForm;
    const values = { period: '2026-11-13T18:00:00.000000Z/2026-11-13T18:44:59.999999Z' };
    expect(convertExact({ range: aligned }, [joined], ctx)).toEqual({ form: 0, values });
    expect(readBack(values, joined, ctx)).toEqual(aligned);
    const object = {
      kind: 'object',
      argument: 'period',
      keys: { from: 'start', to: 'end' },
      as: 'wall',
      resolution: 'ns',
      edge: 'inclusive',
      zone: { argument: 'zone' },
    } satisfies PeriodForm;
    const wall = {
      period: { start: '2026-11-13T12:00:00.000000000', end: '2026-11-13T12:44:59.999999999' },
      zone: 'America/Chicago',
    };
    expect(convertExact({ range: aligned }, [object], { ...ctx, zone: wall.zone })).toEqual({
      form: 0,
      values: wall,
    });
    expect(readBack(wall, object, ctx)).toEqual(aligned);
    for (const bad of ['2026-03-08T02:30:00.000000001', '2026-11-01T01:30:00.000000001']) {
      expect(
        readBack({ ...wall, period: { ...wall.period, start: bad } }, object, ctx),
      ).toBeUndefined();
    }
  });

  it('rounds outward on both sides of epoch zero and preserves the legacy millisecond reader', () => {
    const range = { from: '1969-12-31T23:59:59.999999999Z', to: '1970-01-01T00:00:00.000000001Z' };
    expect(convertForTool({ range }, [form('ms')], undefined, ctx)).toMatchObject({
      conversion: {
        values: { start: '1969-12-31T23:59:59.999Z', end: '1970-01-01T00:00:00.000Z' },
        sent: { from: '1969-12-31T23:59:59.999Z', to: '1970-01-01T00:00:00.001Z' },
      },
    });
    const plain = {
      kind: 'bounds',
      from: { argument: 'start', as: 'iso' },
      to: { argument: 'end', as: 'iso', edge: 'inclusive' },
    } satisfies PeriodForm;
    expect(convertForTool({ range: aligned }, [plain], undefined, ctx)).toEqual({
      conversion: { form: 0, values: { start: aligned.from, end: '2026-11-13T18:44:59Z' } },
    });
    expect(
      readBack({ start: aligned.from, end: '2026-11-13T18:44:59.999999Z' }, plain, {
        ...ctx,
        precise: true,
      }),
    ).toEqual({ from: aligned.from, to: '2026-11-13T18:44:59.999999001Z' });
  });

  it('rejects malformed declared members and applies the digit check to configured values', () => {
    const valid = form('ms');
    expect(formIssue({ ...valid, from: { ...valid.from, as: 'epoch-ms' } })).toContain(
      'resolution',
    );
    expect(formIssue({ ...valid, from: { ...valid.from, resolution: 'minute' } })).toContain(
      'resolution',
    );
    expect(
      formIssue({ kind: 'lookback', argument: 'period', signed: false, resolution: 'us' }),
    ).toContain('resolution');
    expect(parsesUnderForm('2026-11-13T18:00:00.1000Z', valid, 'start')).toBe(false);
    expect(parsesUnderForm('2026-11-13T18:00:00.1Z', valid, 'start')).toBe(true);
  });
});
