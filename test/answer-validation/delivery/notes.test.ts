import { it, expect, vi } from 'vitest';
import { guardedTurn, type DeliverySurface } from '../../../src/doors/observe.js';
import { fixture, current, question, chunks, priorAction } from './turnFixture.js';

it('separates checks from warnings, bytes and permissions across all destinations', async () => {
  const { options, execute, create } = fixture();
  const expected = await guardedTurn(question, { ...fixture().options, priorAction }).read();
  expect(expected).toMatchObject({
    kind: 'review',
    text: expect.stringMatching(/Human judgment required.*72.*rain.*framework/s),
  });
  let show = false;
  let grant = true;
  const sourceLabel = vi.fn(() => 'Station');
  const turn = guardedTurn(question, {
    ...options,
    priorAction,
    allowSurface: () => grant,
    whatWasChecked: { allow: (surface) => show && surface !== 'handoff', sourceLabel },
  });
  expect(turn.notes()).toBeUndefined();
  const [a, b, c] = await Promise.all([
    turn.read(),
    chunks(turn.text('summary')),
    turn.read('handoff'),
  ]);
  expect(a).toEqual(expected);
  expect(c).toEqual(a);
  expect(b).toEqual(['text' in a ? a.text : '']);
  expect(turn.notes()).toBeUndefined();
  expect(sourceLabel).not.toHaveBeenCalled();
  show = true;
  const notes = turn.notes();
  expect(notes?.join(' ')).toMatch(/temperature.*Station.*rain.*framework/is);
  expect(notes?.join(' ')).not.toMatch(/thermometer|UNSAFE|rain_sensor|tempF|today|72/);
  expect(Object.isFrozen(notes)).toBe(true);
  expect(turn.notes('summary')).toEqual(notes);
  expect(turn.notes('handoff')).toBeUndefined();
  expect(sourceLabel.mock.calls.every((args) => (args as unknown[])[0] === 'tempF')).toBe(true);
  grant = false;
  expect(turn.notes()).toBeUndefined();
  expect(execute).toHaveBeenCalledTimes(1);
  expect(create).toHaveBeenCalledTimes(1);
});

it('requires disclosure of the same settled reply and rechecks field grants and cancellation', async () => {
  const { options } = fixture();
  const signal = new AbortController();
  let field = true;
  const turn = guardedTurn(current, {
    ...options,
    mode: 'strict',
    signal: signal.signal,
    authorizeField: (key) => (field ? options.authorizeField?.(key) : undefined),
    whatWasChecked: { allow: () => true },
  });
  expect((await turn.read()).kind).toBe('verified');
  expect(turn.notes('summary')).toBeUndefined();
  expect(turn.notes()?.length).toBe(1);
  field = false;
  expect(turn.notes()).toBeUndefined();
  field = true;
  signal.abort();
  expect(turn.notes()).toBeUndefined();
});

it('neither falls back to drafts nor exposes gaps through a withheld handle', async () => {
  const { options } = fixture();
  const allow = vi.fn(() => true);
  const strict = guardedTurn(question, { ...options, mode: 'strict', whatWasChecked: { allow } });
  expect(await chunks(strict.text())).toEqual([]);
  expect(strict.notes()).toBeUndefined();
  expect(allow).not.toHaveBeenCalled();
  const off = guardedTurn(current, fixture().options);
  expect((await off.read()).kind).toBe('verified');
  expect(off.notes()).toBeUndefined();
});
it('suppresses notes if access changes while deriving an approved source name', async () => {
  let granted = true;
  const turn = guardedTurn(current, {
    ...fixture().options,
    whatWasChecked: {
      allow: (_surface: DeliverySurface) => granted,
      sourceLabel: () => {
        granted = false;
        return 'late';
      },
    },
  });
  expect((await turn.read()).kind).toBe('verified');
  expect(turn.notes()).toBeUndefined();
});

it.each(['before', 'during'])(
  'never swaps matching field labels or sources %s a notes read',
  async (timing) => {
    const { options } = fixture(72, true);
    let visible = 'tempF';
    const turn = guardedTurn(question, {
      ...options,
      authorizeField: (key) => (key === visible ? { label: 'reading', scoped: true } : undefined),
      whatWasChecked: {
        allow: () => true,
        sourceLabel: (key) => {
          if (timing === 'during') visible = 'rain';
          return 'Private ' + key;
        },
      },
    });
    const answer = await turn.read();
    expect(answer).toMatchObject({ kind: 'review', text: expect.stringContaining('72') });
    if (timing === 'before') visible = 'rain';
    expect(turn.notes()).toBeUndefined();
    expect(visible).toBe('rain');
  },
);
