import { expect, it } from 'vitest';
import { readFindingProof } from '../../../../src/answer-validation/discovery/replay/read.js';
import type { SavedFindingProof } from '../../../../src/answer-validation/discovery/replay/types.js';
import { sha256Hex } from '../../../../src/lib/sha256.js';
import { plugin, setup } from '../strategies.fixture.js';
import { run } from './fixture.js';

const unknown = { status: 'unknown', reason: 'incomplete-evidence' };
const read = { retry: true, recovery: 'next-scope' };
const stopped = { retry: false, recovery: 'stop' };
const labels = { strategyId: plugin.id, strategyVersion: plugin.version };
const builtin = {
  strategyMode: 'builtin',
  strategyOutcome: 'selected',
  defaultRecovery: 'next-scope',
};
const automatic = { ...builtin, strategyMode: 'auto', ...labels };

// Give the changed bytes a matching test pin so the reader has to check the decision itself.
function saved(proof: SavedFindingProof) {
  const packet = JSON.parse(proof.record);
  const rows: {
    id: string;
    stage: string;
    facts: Record<string, unknown>;
    parents: { step: string; kind: string; via?: string }[];
  }[] = packet.rows;
  function reopen(step = rows[6].id) {
    const record = JSON.stringify(packet);
    return readFindingProof(
      {
        authorize: () => true,
        pin: { ...proof.pin, sha256: sha256Hex(record) },
        read: () => record,
      },
      step,
    );
  }
  return { rows, reopen };
}

it('preserves current strategy facts and leaves legacy reads unattributed', async () => {
  const { proof, calls } = await run('recovered');
  const { rows, reopen } = saved(proof);
  expect(rows[6].facts).toEqual({ ...read, ...builtin });
  for (const facts of [
    rows[6].facts,
    { ...read, ...automatic },
    { ...read, ...automatic, strategyMode: 'override' },
    read,
  ]) {
    rows[6].facts = facts;
    const step = await reopen();
    if (step.status !== 'recorded') throw Error('Expected recovery evidence');
    expect(step.stage).toBe('recover');
    expect(step.facts).toEqual(facts);
  }
  expect(calls()).toBe(2);
});

it('refuses mismatched actions, partial identities and extra fields even with a fresh pin', async () => {
  const { rows, reopen } = saved((await run('recovered')).proof);
  for (const facts of [
    { ...read, recovery: 'refresh' },
    { ...read, retry: false },
    { ...read, strategyMode: 'auto' },
    { ...read, ...builtin, ...labels },
    { ...read, ...builtin, strategyMode: 'auto' },
    { ...read, ...builtin, strategyMode: 'override', strategyId: plugin.id },
    { ...read, ...automatic, strategyId: 'REDACTED' },
    { ...read, ...automatic, strategyVersion: 'private text' },
    { ...read, ...automatic, strategyMode: 'other' },
    { ...read, ...automatic, strategyOutcome: 'invalid' },
    { ...read, ...automatic, defaultRecovery: 'refresh' },
    { ...read, ...automatic, message: 'private' },
  ]) {
    rows[6].facts = facts;
    expect(await reopen(), JSON.stringify(facts)).toEqual(unknown);
  }
});

it('admits only the labels and outcomes possible for a stopped strategy', async () => {
  const { proofs } = await setup([{ ...plugin, choose: () => 'stop' }]).run();
  const { rows, reopen } = saved(proofs[0]);
  for (const [strategyMode, strategyOutcome, labeled, accepted] of [
    ['auto', 'ambiguous', false, true],
    ['override', 'inapplicable', false, true],
    ['override', 'missing', false, true],
    ['auto', 'error', false, true],
    ['auto', 'error', true, true],
    ['override', 'invalid', true, true],
    ['builtin', 'selected', false, false],
    ['auto', 'missing', false, false],
    ['override', 'ambiguous', false, false],
    ['override', 'missing', true, false],
    ['auto', 'invalid', false, false],
    ['auto', 'other', false, false],
  ] as const) {
    const facts = {
      ...stopped,
      defaultRecovery: 'next-scope',
      strategyMode,
      strategyOutcome,
      ...(labeled && labels),
    };
    rows[6].facts = facts;
    expect(await reopen(), JSON.stringify(facts)).toMatchObject(
      accepted ? { status: 'recorded', facts } : unknown,
    );
  }
  rows[6].facts = { ...stopped, ...automatic };
  rows[6].parents = rows[6].parents.filter((link) => link.via !== 'gap');
  expect(await reopen()).toEqual(unknown);
});

it('refuses a second strategy decision even when another requested scope remains unchecked', async () => {
  const x = setup([plugin]);
  const dispatch = x.host.dispatch;
  x.host.dispatch = async (...args) => {
    const result = await dispatch(...args);
    return { ...result, receipt: { ...result.receipt, matches: 0, usable: 0 } };
  };
  const { rows, reopen } = saved((await x.run()).proofs[0]);
  expect(rows[12].facts.gap).toBe('unchecked-scope');
  const second = rows[13];
  expect(second.facts).toEqual(stopped);
  // Supply a valid link too, isolating the rule that only the first gap can trigger selection.
  if (!second.parents.some((p) => p.via === 'gap'))
    second.parents.push({ kind: 'data', step: rows[12].id, via: 'gap' });
  expect(await reopen(second.id)).toMatchObject({
    status: 'recorded',
    stage: 'recover',
    facts: stopped,
  });
  for (const strategyMode of ['auto', 'override']) {
    second.facts = { ...stopped, ...automatic, strategyMode };
    expect(await reopen(second.id)).toEqual(unknown);
  }
});
