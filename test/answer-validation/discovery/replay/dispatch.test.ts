import { expect, it } from 'vitest';
import { readFindingProof } from '../../../../src/answer-validation/discovery/replay/read.js';
import { sha256Hex } from '../../../../src/lib/sha256.js';
import { setup } from '../strategies.fixture.js';
import { run, walk } from './fixture.js';

it.each(['denied', 'thrown'] as const)(
  'tracks the recovery callback independently of the first successful dispatch (%s)',
  async (reason) => {
    const x = setup([]);
    let checks = 0;
    let calls = 0;
    const { authorize, dispatch } = x.host;
    x.host.authorize = (read) => {
      if (read.action !== 'initial' && ++checks === 2 && reason === 'denied') return;
      return authorize(read);
    };
    x.host.dispatch = (read, grant) => {
      calls++;
      if (read.action !== 'initial') throw Error('private driver detail');
      return dispatch(read, grant);
    };
    const { reads, proofs } = await x.run();
    const { pin, record } = proofs[0];
    const steps = await walk({ pin, read: () => record, authorize: () => true });
    const attempted = reason === 'thrown';
    expect(calls).toBe(attempted ? 2 : 1);
    expect(reads).toBe(calls);
    expect(pin.references).toHaveLength(1);
    expect(steps[0].facts.answer).toBe('unknown');
    expect(steps.find((row) => row.id === 'read#11')?.facts).toEqual({
      didRead: false,
      stop: attempted ? 'read-error' : 'denied',
      dispatchAttempted: attempted,
      receiptAccepted: false,
      execution: attempted ? 'unknown' : 'not-dispatched',
    });
    expect(steps.find((row) => row.id === 'read#4')?.facts).not.toHaveProperty('dispatchAttempted');
    expect(JSON.stringify(steps)).not.toContain('private');
  },
);

it('records the callback separately from a denial after the host returned', async () => {
  const x = setup([]);
  x.host.canUse = () => false;
  const { proofs, reads } = await x.run();
  const { pin, record } = proofs[0];
  expect(reads).toBe(1);
  expect(pin.references).toEqual([]);
  expect(
    await readFindingProof({ pin, read: () => record, authorize: () => true }, 'read#4'),
  ).toMatchObject({
    facts: {
      stop: 'denied',
      dispatchAttempted: true,
      receiptAccepted: false,
      execution: 'unknown',
    },
  });
});

it('does not infer invocation from a read error before reaching the callback', async () => {
  const x = setup([]);
  Object.defineProperty(x.host, 'dispatch', {
    get() {
      throw Error('private binding failure');
    },
  });
  const { proofs, reads } = await x.run();
  const { pin, record } = proofs[0];
  expect(reads).toBe(0);
  expect(
    await readFindingProof({ pin, read: () => record, authorize: () => true }, 'read#4'),
  ).toMatchObject({
    facts: {
      stop: 'read-error',
      dispatchAttempted: false,
      receiptAccepted: false,
      execution: 'not-dispatched',
    },
  });
  expect(record).not.toContain('private');
});

it('keeps legacy stops unqualified and refuses incomplete or contradictory dispatch facts', async () => {
  const { proof, reader } = await run('dispatch-stop');
  const packet = JSON.parse(proof.record);
  const legacy = { didRead: false, stop: 'read-error' };
  const stop = { ...legacy, dispatchAttempted: true, receiptAccepted: false, execution: 'unknown' };
  function reopen(facts: object) {
    packet.rows[4].facts = facts;
    const record = JSON.stringify(packet);
    const pin = { ...reader.pin, sha256: sha256Hex(record) };
    return readFindingProof({ ...reader, pin, read: () => record }, 'read#4');
  }
  expect(await reopen(legacy)).toMatchObject({ status: 'recorded', facts: legacy });
  expect(await reopen(stop)).toMatchObject({ status: 'recorded', facts: stop });
  for (const facts of [
    { ...legacy, dispatchAttempted: true },
    { ...stop, dispatchAttempted: false },
    { ...stop, execution: 'completed' },
    { ...stop, receiptAccepted: true },
    { ...stop, stop: 'budget' },
    { ...stop, stop: 'expired' },
    { ...stop, message: 'private' },
  ])
    expect(await reopen(facts)).toEqual({ status: 'unknown', reason: 'incomplete-evidence' });
});
