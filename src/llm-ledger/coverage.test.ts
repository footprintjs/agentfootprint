import { expect, it } from 'vitest';

import { createLedger } from './ledger.js';
import { memoryLedgerStore } from './memoryStore.js';
import type { LedgerEntry } from './types.js';

const clock = () => '2026-11-27T10:00:00Z';
const rules = ['cited@1', 'traceable-values@2', 'time-window@2'];

it('opens a sure claim on a cited cap, in both preview and submit', async () => {
  const store = memoryLedgerStore();
  const ledger = createLedger({ store, clock });
  const opened = await ledger.host.open({ rules, askRunsRules: true });
  expect(opened.ok).toBe(true);
  const session = opened.session as string;
  const record = await ledger.host.record(session, {
    source: 'logs',
    text: 'id-1234',
    limit: { rows: 1, hit: true },
  });
  expect(record.ok).toBe(true);
  const agent = createLedger({ store, clock }).agentFor(session);
  expect(
    await agent.note({
      kind: 'claim',
      claimStanding: 'sure',
      text: 'id-1234',
      cites: [2],
    }),
  ).toMatchObject({ ok: true });
  const expected = {
    ok: true,
    report: {
      claims: [
        {
          checks: expect.arrayContaining([
            expect.objectContaining({
              rule: 'time-window@2',
              disposition: 'unreachable',
              verdict: 'open',
              restsOn: [2],
              counts: expect.objectContaining({ missing: 0 }),
            }),
          ]),
        },
      ],
    },
  };
  expect(await agent.ask()).toMatchObject(expected);
  expect(await agent.submit({ draft: 'id-1234', claims: [3] })).toMatchObject(expected);
});

it('refuses typed standing before append on a restored v1 ledger', async () => {
  const store = memoryLedgerStore();
  const ledger = createLedger({ store, clock });
  const opened = await ledger.host.open();
  const session = opened.session as string;
  const agent = createLedger({ store, clock }).agentFor(session);
  expect(
    await agent.note({
      kind: 'claim',
      text: 'id-1234',
      claimStanding: 'qualified',
      cites: [],
    }),
  ).toMatchObject({ ok: false, refused: 'bad-input' });
  expect((await store.load(session)).seq).toBe(1);
  expect(await agent.note({ kind: 'claim', text: 'id-1234', cites: [] })).toMatchObject({
    ok: true,
  });
});

it('refuses a restored v1 log with an illegally stamped note before evaluating', async () => {
  const store = memoryLedgerStore();
  const ledger = createLedger({ store, clock });
  const opened = await ledger.host.open({ askRunsRules: true });
  const session = opened.session as string;
  const agent = ledger.agentFor(session);
  expect(await agent.note({ kind: 'claim', text: 'id-1234', cites: [] })).toMatchObject({
    ok: true,
  });

  const restored = createLedger({
    clock,
    store: {
      append: store.append,
      async load(id) {
        const log = await store.load(id);
        return {
          ...log,
          entries: log.entries.map((entry) =>
            entry.kind === 'note' ? { ...entry, claimStanding: 'sure' } : entry,
          ),
        };
      },
    },
  }).agentFor(session);
  const refused = { ok: false, refused: 'store-refused', store: 'malformed' };
  expect(await restored.ask()).toMatchObject(refused);
  expect(await restored.submit({ draft: 'id-1234', claims: [2] })).toMatchObject(refused);
  expect((await store.load(session)).seq).toBe(2);
});

it('keeps qualified, uncited, withdrawn and out-of-window evidence out of the coverage decision', async () => {
  const ledger = createLedger({ store: memoryLedgerStore(), clock });
  const opened = await ledger.host.open({ rules, askRunsRules: true });
  const session = opened.session as string;
  const window = { from: '2026-11-27T10:00:00Z', to: '2026-11-27T11:00:00Z' };
  const later = { from: window.to, to: '2026-11-27T12:00:00Z' };
  for (const input of [
    { source: 'in', text: 'id-1234', window },
    { source: 'later', text: 'id-1234', window: later, limit: { rows: 1, hit: true } },
    { source: 'uncited', text: 'id-1234', limit: { rows: 1, hit: true } },
  ])
    expect(await ledger.host.record(session, input)).toMatchObject({ ok: true });
  const agent = ledger.agentFor(session);
  for (const input of [
    { claimStanding: 'sure', window, cites: [2, 3] },
    { claimStanding: 'qualified', cites: [3] },
    { claimStanding: 'sure', cites: [3] },
  ])
    expect(await agent.note({ kind: 'claim', text: 'id-1234', ...input })).toMatchObject({
      ok: true,
    });
  expect(await agent.withdraw({ note: 7, why: 'superseded' })).toMatchObject({ ok: true });
  expect(await agent.ask()).toMatchObject({
    ok: true,
    report: {
      claims: [5, 6].map((note) => ({
        note,
        checks: expect.arrayContaining([
          expect.objectContaining({
            rule: 'time-window@2',
            disposition: 'not-applicable',
          }),
        ]),
      })),
    },
  });
});

it.each([
  {
    input: { text: '', nothingFound: true },
    label: 'coverage: a cited search reported no result',
  },
  {
    input: { text: Array.from({ length: 2_060 }, (_, i) => `id-${i}`).join(' ') },
    label: 'coverage: a cited receipt was cut',
  },
  {
    input: { text: 'id-1234' },
    window: { from: '2026-11-27T10:00:00Z', to: '2026-11-27T11:00:00Z' },
    label: 'coverage: cited windows do not establish the claimed extent',
  },
])('records $label on a sure ruled-out note', async ({ input, window, label }) => {
  const store = memoryLedgerStore();
  const ledger = createLedger({ store, clock });
  const opened = await ledger.host.open({ rules });
  const session = opened.session as string;
  expect(await ledger.host.record(session, { source: 'logs', ...input })).toMatchObject({
    ok: true,
  });
  const agent = ledger.agentFor(session);
  expect(
    await agent.note({
      kind: 'ruled-out',
      text: 'None found.',
      claimStanding: 'sure',
      cites: [2],
      ...(window === undefined ? {} : { window }),
    }),
  ).toMatchObject({ ok: true });
  expect(await agent.submit({ draft: 'None found.', claims: [3] })).toMatchObject({ ok: true });
  expect((await store.load(session)).entries).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        kind: 'check',
        rule: 'time-window@2',
        subject: { note: 3 },
        verdict: 'open',
        decision: expect.objectContaining({ label }),
      }),
    ]),
  );
});

it('refuses a session pinning both time rules before writing a log', async () => {
  const store = memoryLedgerStore();
  const ledger = createLedger({ store, clock });
  expect(await ledger.host.open({ rules: [...rules, 'time-window@1'] })).toMatchObject({
    ok: false,
    refused: 'bad-input',
  });
});

it.each([
  { kind: 'question', claimStanding: 'sure' },
  { kind: 'claim', claimStanding: 'unknown' },
])('refuses $kind with standing $claimStanding at both admission doors', async (input) => {
  const store = memoryLedgerStore();
  const ledger = createLedger({ store, clock });
  const opened = await ledger.host.open({ rules });
  const session = opened.session as string;
  const agent = ledger.agentFor(session);
  const fields = { text: 'id-1234', cites: [] };
  expect(await agent.note({ ...fields, ...input })).toMatchObject({
    ok: false,
    refused: 'bad-input',
  });
  await expect(
    store.append(session, 1, [
      {
        ...fields,
        kind: 'note',
        noteKind: input.kind,
        claimStanding: input.claimStanding,
        v: 1,
        by: 'agent',
        how: 'observed',
        seq: 2,
        at: clock(),
      } as unknown as LedgerEntry,
    ]),
  ).rejects.toMatchObject({ code: 'malformed', field: 'claimStanding' });
  expect((await store.load(session)).seq).toBe(1);
});

it('cannot replace a pinned coverage rule through the host registry', async () => {
  const store = memoryLedgerStore();
  const ledger = createLedger({ store, clock });
  const opened = await ledger.host.open({ rules });
  const stored = await store.load(opened.session as string);
  expect(stored.entries[0]).toMatchObject({ rules: expect.arrayContaining(['time-window@2']) });
  expect(() =>
    createLedger({
      store,
      clock,
      rules: [
        {
          id: 'time-window',
          version: 2,
          appliesTo: ['claim'],
          decide: () => ({ outcome: 'checked-pass', restsOn: [] }),
        },
      ],
    }),
  ).toThrow('bad-id');
});

// time-window@3: the same coverage law without v2's `cut` row. A receipt's `cut` counts what the ledger did not
// keep (its own token and byte caps), never what the agent was not shown.
const v3 = ['cited@1', 'traceable-values@2', 'time-window@3'];

async function sureRuledOut(
  pinned: readonly string[],
  input: Record<string, unknown>,
  window?: { from: string; to: string },
) {
  const store = memoryLedgerStore();
  const ledger = createLedger({ store, clock });
  const opened = await ledger.host.open({ rules: [...pinned] });
  expect(opened.ok).toBe(true);
  const session = opened.session as string;
  expect(await ledger.host.record(session, { source: 'logs', ...input })).toMatchObject({
    ok: true,
  });
  const agent = ledger.agentFor(session);
  expect(
    await agent.note({
      kind: 'ruled-out',
      text: 'None found.',
      claimStanding: 'sure',
      cites: [2],
      ...(window === undefined ? {} : { window }),
    }),
  ).toMatchObject({ ok: true });
  expect(await agent.submit({ draft: 'None found.', claims: [3] })).toMatchObject({ ok: true });
  const { entries } = await store.load(session);
  const receipt = entries[1] as { cut?: unknown };
  const check = entries.find((e) => e.kind === 'check' && e.rule.startsWith('time-window@'));
  return { receipt, check: check as Extract<LedgerEntry, { kind: 'check' }> };
}

const capped = { text: Array.from({ length: 2_060 }, (_, i) => `id-${i}`).join(' ') };

it('time-window@3 does not open a sure note on the ledger’s own cap; v2 still does', async () => {
  const three = await sureRuledOut(v3, capped);
  expect(three.receipt.cut).toBeDefined();
  expect(three.check).toMatchObject({
    rule: 'time-window@3',
    disposition: 'not-applicable',
    decision: expect.objectContaining({
      label: 'coverage: no gap shown in the relevant citations',
    }),
  });
  expect(three.check.verdict).toBeUndefined();
  const two = await sureRuledOut(rules, capped);
  expect(two.check).toMatchObject({
    rule: 'time-window@2',
    verdict: 'open',
    decision: expect.objectContaining({ label: 'coverage: a cited receipt was cut' }),
  });
});

it.each([
  { input: { text: '', nothingFound: true }, label: 'coverage: a cited search reported no result' },
  {
    input: { text: 'id-1234', limit: { rows: 1, hit: true } },
    label: 'coverage: a cited receipt hit its row limit',
  },
  {
    input: { text: 'id-1234' },
    window: { from: '2026-11-27T10:00:00Z', to: '2026-11-27T11:00:00Z' },
    label: 'coverage: cited windows do not establish the claimed extent',
  },
])('time-window@3 still records $label', async ({ input, window, label }) => {
  const { check } = await sureRuledOut(v3, input, window);
  expect(check).toMatchObject({
    rule: 'time-window@3',
    verdict: 'open',
    decision: expect.objectContaining({ label }),
  });
});

it.each([
  ['time-window@2', 'time-window@3'],
  ['time-window@1', 'time-window@3'],
])('refuses a session pinning %s and %s together', async (a, b) => {
  const ledger = createLedger({ store: memoryLedgerStore(), clock });
  expect(await ledger.host.open({ rules: ['cited@1', a, b] })).toMatchObject({
    ok: false,
    refused: 'bad-input',
  });
});
