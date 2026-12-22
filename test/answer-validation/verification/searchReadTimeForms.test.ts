import { expect, it } from 'vitest';
import type { DeclaredPeriod, ToolPeriod, ToolSearch } from '../../../src/index.js';
import { readTime } from '../../../src/answer-validation/verification/fields/search/readTime.js';
import { searchLimit } from '../../../src/answer-validation/verification/fields/search/relation.js';
import type { ComposedCoverage } from '../../../src/semantics/coverage/composedCoverage.js';
import { composeChecked } from '../../../src/semantics/coverage/search/facets.js';
import { readArgument } from '../../../src/semantics/coverage/search/inEffect.js';
import { search, type Args } from './searchFixture.js';

type Span = DeclaredPeriod['queried'];
const from = '2026-12-21T10:00:00.000Z';
const to = '2026-12-21T12:00:00.000Z';
const held = { from: '2026-12-01T00:00:00Z', to: '2026-12-22T00:00:00Z' };
const two = { from, to };
const day = { from: '2026-12-20T06:00:00.000Z', to: '2026-12-21T05:59:59.999Z' };
const tz = 'America/Chicago';
const lookback = { argument: 'window', spelling: 'lookback' } as const;
const joined = { window: from + '..' + to };
const window = { window: '2h' };
const point = (at: string) => ({ from: at, to: at });

function bounds(as: 'iso' | 'epoch-ms' | 'epoch-s', edge: 'inclusive' | 'exclusive'): ToolPeriod {
  return {
    forms: [{ kind: 'bounds', from: { argument: 'from', as }, to: { argument: 'to', as, edge } }],
  };
}

// The four positions are a match, absence, zero and a positive total.
function decisions(
  asked: Args,
  period: ToolPeriod | undefined,
  queried?: Span,
  options: {
    sent?: Args;
    held?: DeclaredPeriod['held'];
    arguments?: ToolSearch['arguments'];
    gap?: string;
  } = {},
) {
  const declaration = {
    dispatchedAt: to,
    resultId: 'one',
    period,
    search: {
      ...search,
      arguments:
        options.arguments ?? Object.keys(asked).map((name) => ({ name, role: 'period' as const })),
    },
  };
  const checked = composeChecked({
    ...declaration,
    readings: declaration.search.arguments.map((arg) => [
      arg,
      readArgument(arg, options.sent ?? asked),
    ]),
  });
  const { gap } = options;
  const row: ComposedCoverage = {
    kind: 'ledger',
    composed: 'local',
    resultId: declaration.resultId,
    handle: 'r1',
    toolName: 'audit',
    iteration: 1,
    checked,
    complete: gap === undefined,
    gaps: gap === undefined ? [] : [{ kind: 'prose', what: gap }],
    notChecked: gap === undefined ? [] : [{ what: gap }],
    cannotCover: [],
    ...(queried && { period: { queried, held: options.held ?? held } }),
  };
  return [true, false, 0, 3].map((value) => {
    const kind = typeof value === 'boolean' ? 'boolean' : 'count';
    return searchLimit(
      readTime,
      { key: 'answer', kind, from: 'search', asked },
      value,
      row,
      declaration,
    )?.reason;
  });
}

const same = [undefined, undefined, undefined, undefined];
const narrower = [undefined, 'search-narrower', 'search-narrower', 'search-narrower'];
const wider = ['search-wider', undefined, undefined, 'search-wider'];
const other = Array(4).fill('search-other');
const unavailable = Array(4).fill('search-scope-unavailable');

const shapes: [string, Args, ToolPeriod, Span][] = [
  ['look-back', window, lookback, two],
  ['signed look-back', { window: '-2h' }, { argument: 'window', spelling: 'signed-lookback' }, two],
  ['one range', joined, { argument: 'window', spelling: 'iso-range' }, two],
  ['second accepted form', joined, { argument: 'window', accepts: ['lookback', 'iso-range'] }, two],
  ['ISO bounds', two, bounds('iso', 'exclusive'), two],
  [
    'milliseconds',
    { from: Date.parse(from), to: Date.parse(to) },
    bounds('epoch-ms', 'exclusive'),
    two,
  ],
  [
    'seconds',
    { from: Date.parse(from) / 1000, to: Date.parse(to) / 1000 },
    bounds('epoch-s', 'exclusive'),
    two,
  ],
  [
    'object',
    { window: { a: from, b: to } },
    {
      forms: [
        {
          kind: 'object',
          argument: 'window',
          keys: { from: 'a', to: 'b' },
          as: 'iso',
          edge: 'exclusive',
        },
      ],
    },
    two,
  ],
  [
    'calendar day',
    { day: '2026-12-20', tz },
    { forms: [{ kind: 'day', argument: 'day', zone: { argument: 'tz' } }] },
    day,
  ],
  [
    'wall times',
    { window: '2026-12-21T04:00:00..2026-12-21T06:00:00', tz },
    { argument: 'window', spelling: 'wall-range', zoneArgument: 'tz' },
    { from, to: '2026-12-21T12:00:00.999Z' },
  ],
];

it.each(shapes)('checks the actual read for %s', (_, asked, period, expected) => {
  const shift = (start: number, end: number) => ({
    from: new Date(Date.parse(expected.from) + start * 3600000).toISOString(),
    to: new Date(Date.parse(expected.to) + end * 3600000).toISOString(),
  });
  expect(decisions(asked, period, expected)).toEqual(same);
  expect(decisions(asked, period, shift(-48, -48))).toEqual(other);
  expect(decisions(asked, period, shift(1, 0))).toEqual(narrower);
  expect(decisions(asked, period, shift(-5, 0))).toEqual(wider);
  expect(decisions(asked, period, shift(-1, -1))).toEqual(other);
});

it.each([
  ['no fraction', { from: '2026-12-21T10:00:00Z', to: '2026-12-21T12:00:00Z' }],
  ['a zero offset', { from: '2026-12-21T10:00:00+00:00', to: '2026-12-21T12:00:00+00:00' }],
  ['another zone', { from: '2026-12-21T04:00:00-06:00', to: '2026-12-21T06:00:00-06:00' }],
])('takes equal instants as one window when written with %s', (_, spelled) => {
  const period = bounds('iso', 'exclusive');
  expect(decisions(two, period, two, { sent: spelled })).toEqual(same);
  expect(decisions(spelled, period, two, { sent: two })).toEqual(same);
  // What the tool really read still decides.
  expect(decisions(two, period, day, { sent: spelled })).toEqual(other);
});

it.each([
  { from: '2026-12-21T10:00:00-06:00', to: '2026-12-21T12:00:00-06:00' },
  { from: '2026-12-21T10:00:00.000001Z', to },
  { from: '2026-12-20T10:00:00Z', to: '2026-12-20T12:00:00Z' },
])('keeps a call for other instants apart (%j)', (sent) => {
  expect(decisions(two, bounds('iso', 'exclusive'), two, { sent })).toEqual(other);
});

it.each([
  ['2h', '2h', '2h'],
  ['2h', '120m', '2h'],
  ['2h', '120m', '120m'],
  ['120m', '2h', '120m'],
])('asked %s, called %s: a skipped window %s is the window that ran', (asked, sent, gap) => {
  const options = { sent: { window: sent }, gap: 'window: ' + gap };
  const incomplete = Array(3).fill('search-incomplete');
  expect(decisions({ window: asked }, lookback, two, options)).toEqual([
    'search-other',
    ...incomplete,
  ]);
  expect(decisions({ window: asked }, lookback, two, { sent: options.sent })).toEqual(same);
});

it('honors the declared end edge and rejects a read even one nanosecond before the start', () => {
  const exclusive = bounds('iso', 'exclusive');
  expect(decisions(two, exclusive, point(from))).toEqual(narrower);
  expect(decisions(two, exclusive, point(to))).toEqual(other);
  expect(decisions(two, bounds('iso', 'inclusive'), point(to))).toEqual(narrower);
  expect(decisions(two, exclusive, point('2026-12-21T09:59:59.999999999Z'))).toEqual(other);
  expect(decisions(two, exclusive, point('2026-12-21T06:00:00-06:00'))).toEqual(other);
});

it('does not collapse a sub-millisecond request into a match for a wider read', () => {
  const period: ToolPeriod = {
    forms: [
      {
        kind: 'bounds',
        from: { argument: 'from', as: 'iso', resolution: 'us' },
        to: { argument: 'to', as: 'iso', resolution: 'us', edge: 'inclusive' },
      },
    ],
  };
  const asked = { from: '2026-12-21T10:00:00.000001Z', to: '2026-12-21T10:00:00.000002Z' };
  expect(decisions(asked, period, asked)).toEqual(same);
  expect(decisions(asked, period, two)).toEqual(wider);
  expect(decisions(asked, period, point(from))).toEqual(other);
});

it('does not invent overlap from the sampling interval or tolerate a shift on absolute bounds', () => {
  expect(
    decisions(window, { ...lookback, granularity: '1m' }, point('2026-12-21T09:59:50Z')),
  ).toEqual(other);
  const late = { from: '2026-12-21T10:00:00.050Z', to: '2026-12-21T12:00:00.050Z' };
  expect(decisions(two, bounds('iso', 'exclusive'), late)).toEqual(other);
});

it('uses a declared default and treats any time as everything held', () => {
  const omitted = (whenOmitted: string | { any: true }) => ({
    arguments: [{ name: 'window', role: 'period' as const, whenOmitted }],
  });
  expect(decisions({}, lookback, two, omitted('2h'))).toEqual(same);
  expect(decisions({}, lookback, point(from), omitted('2h'))).toEqual(narrower);
  const any = omitted({ any: true });
  expect(decisions({}, undefined, held, any)).toEqual(same);
  expect(decisions({}, undefined, two, any)).toEqual(narrower);
  expect(decisions({}, undefined, two, { ...any, held: 'unknown' })).toEqual([
    undefined,
    'search-incomplete',
    'search-incomplete',
    'search-incomplete',
  ]);
});

it('requires a readable declaration only when both a read and time arguments exist', () => {
  expect(decisions(window, undefined, two)).toEqual(unavailable);
  expect(decisions({ window: 'today' }, lookback, two)).toEqual(unavailable);
  expect(decisions({ window: '9999999d' }, lookback, two)).toEqual(unavailable);
  expect(
    decisions(
      { day: '2026-12-20' },
      {
        forms: [{ kind: 'day', argument: 'day', zone: { argument: 'tz' } }],
      },
      day,
    ),
  ).toEqual(unavailable);
  expect(decisions(window, undefined)).toEqual(same);
  expect(decisions({}, undefined, two)).toEqual(same);
});

it('refuses a declared end that cannot be converted to a half-open range', () => {
  const throughLastMillisecond = { from, to: '9999-12-31T23:59:59.999Z' };
  expect(
    decisions(window, lookback, throughLastMillisecond, { held: throughLastMillisecond }),
  ).toEqual(unavailable);
});

it('cannot offset checking fewer locations by checking a wider window', () => {
  const options = {
    sent: { ...window, log: ['A'] },
    arguments: [
      { name: 'window', role: 'period' },
      { name: 'log', role: 'population' },
    ],
  } as const;
  const asked = { ...window, log: ['A', 'B'] };
  expect(decisions(asked, lookback, two, options)).toEqual(narrower);
  expect(decisions(asked, lookback, { from: held.from, to }, options)).toEqual(other);
});

it('does not locate a match in a retained sample at an excluded end', () => {
  expect(decisions(two, bounds('iso', 'exclusive'), two, { held: point(to) })[0]).toBe(
    'search-other',
  );
  expect(decisions(two, bounds('iso', 'inclusive'), two, { held: point(to) })[0]).toBeUndefined();
  expect(decisions(two, bounds('iso', 'exclusive'), two, { held: point(from) })[0]).toBeUndefined();
});

it.each(['us', 'ns'] as const)(
  'compares aligned bounds on the declared %s grid exactly',
  (resolution) => {
    const period: ToolPeriod = {
      forms: [
        {
          kind: 'bounds',
          from: { argument: 'from', as: 'iso', resolution },
          to: { argument: 'to', as: 'iso', edge: 'exclusive', resolution },
        },
      ],
    };
    expect(decisions(two, period, { from, to: '2026-12-21T12:00:00.000000005Z' })).toEqual(wider);
    expect(decisions(two, period, two)).toEqual(wider);
    expect(decisions(two, period, { from, to: '2026-12-21T11:59:59.999999999Z' })).toEqual(same);
  },
);

it('preserves fractions reported by the tool even on a millisecond request', () => {
  const period = bounds('iso', 'exclusive');
  const last = '2026-12-21T11:59:59.999999999Z';
  expect(decisions(two, period, { from, to: '2026-12-21T12:00:00.000000005Z' })).toEqual(wider);
  expect(decisions(two, period, { from: '2026-12-21T10:00:00.000000005Z', to: last })).toEqual(
    narrower,
  );
});

it('one sample in a two-tick request establishes only a match', () => {
  const period = bounds('iso', 'exclusive');
  const first = '2026-12-21T11:59:59.998Z';
  const last = '2026-12-21T11:59:59.999Z';
  const asked = { from: first, to };
  expect(decisions(asked, period, point(first))).toEqual(narrower);
  expect(decisions(asked, period, point(last))).toEqual(narrower);
  expect(decisions(asked, period, { from: first, to: last })).toEqual(same);
  expect(decisions({ from: last, to }, period, point(last))).toEqual(same);
  expect(decisions({ from: last, to }, period, { from: first, to })).toEqual(wider);
});

it('rejects conflicting readable forms in either order, and accepts agreement', () => {
  const [s] = bounds('epoch-s', 'exclusive').forms!;
  const [ms] = bounds('epoch-ms', 'exclusive').forms!;
  const seconds = { from: 1797768000, to: 1797854400 };
  const actual = {
    from: new Date(seconds.from * 1000).toISOString(),
    to: new Date(seconds.to * 1000 - 1).toISOString(),
  };
  expect(decisions(seconds, { forms: [s, ms] }, actual)).toEqual(unavailable);
  expect(decisions(seconds, { forms: [ms, s] }, actual)).toEqual(unavailable);
  expect(decisions(seconds, { forms: [s, s] }, actual)).toEqual(same);
});

it('checks a declared period even if its argument was classified as a filter', () => {
  const options = { arguments: [{ name: 'window', role: 'filter' }] } as const;
  expect(decisions(window, lookback, two, options)).toEqual(same);
  expect(decisions(window, lookback, day, options)).toEqual(other);
  expect(decisions(window, undefined, day, options)).toEqual(same);
  expect(decisions(window, lookback, undefined, options)).toEqual(same);
});
