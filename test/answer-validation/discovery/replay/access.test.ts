import { describe, expect, it, vi } from 'vitest';
import { readFindingProof } from '../../../../src/answer-validation/discovery/replay/read.js';
import type { FindingProofAccess } from '../../../../src/answer-validation/discovery/replay/types.js';
import { run } from './fixture.js';

const unknown = { status: 'unknown', reason: 'incomplete-evidence' };
const unavailable = { status: 'unavailable' };

describe('one trusted finding per caller', () => {
  it('rechecks each referenced occurrence on every step, including after the saved read', async () => {
    const { reader, proof } = await run('recovered');
    const authorize = vi.fn((_access: FindingProofAccess) => true);
    const read = vi.fn(reader.read);
    const result = await readFindingProof({ ...reader, read, authorize });
    if (result.status !== 'recorded') throw Error('Expected the answer');
    const refs = authorize.mock.calls.flatMap(([r]) => (r.occurrence ? [r.occurrence] : []));
    expect(refs).toEqual(
      [...proof.pin.references, ...proof.pin.references].map((r) => r.occurrence),
    );
    const withdrawn = vi.fn((ref: FindingProofAccess) => ref.occurrence !== 'private-result-1');
    expect(
      await readFindingProof({ ...reader, read, authorize: withdrawn }, result.parents[0].step),
    ).toEqual(unavailable);
    expect(read).toHaveBeenCalledTimes(1);
    let revoked = false;
    expect(
      await readFindingProof({
        ...reader,
        authorize: (ref) => !revoked || ref.scope !== 'west',
        async read() {
          revoked = true;
          return proof.record;
        },
      }),
    ).toEqual(unavailable);
  });

  it('does not open storage on a denied scope, failed policy, invalid question or cancellation', async () => {
    const { reader } = await run('recovered');
    const read = vi.fn(reader.read);
    expect(
      await readFindingProof({ ...reader, read, authorize: (ref) => ref.scope !== 'east' }),
    ).toEqual(unavailable);
    expect(
      await readFindingProof({
        ...reader,
        read,
        authorize: () => {
          throw Error('private');
        },
      }),
    ).toEqual(unavailable);
    expect(await readFindingProof({ ...reader, read }, 'answer', AbortSignal.abort())).toEqual(
      unavailable,
    );
    expect(await readFindingProof({ ...reader, read }, 'x'.repeat(129))).toEqual(unavailable);
    expect(read).not.toHaveBeenCalled();
  });

  it('requires exact original bytes even on a later read', async () => {
    const { reader, proof } = await run('direct');
    expect((await readFindingProof(reader)).status).toBe('recorded');
    for (const record of [
      undefined,
      '',
      '{',
      proof.record.slice(0, -1),
      proof.record.replace('found', 'unknown'),
      'a'.repeat(65537),
    ])
      expect(await readFindingProof({ ...reader, read: () => record })).toEqual(unknown);
    expect(
      await readFindingProof({
        ...reader,
        read: () => {
          throw Error('secret-key');
        },
      }),
    ).toEqual(unknown);
    expect(await readFindingProof(reader, 'toString')).toEqual(unavailable);
    expect(await readFindingProof(reader, '__proto__')).toEqual(unavailable);
  });

  it('rejects unrelated references and detached approvals', async () => {
    const { reader } = await run('direct');
    for (const change of [
      { runId: 'other' },
      { factId: 'other' },
      { revision: 'other' },
      { references: [] },
      { scopes: ['west'] },
    ])
      expect(await readFindingProof({ ...reader, pin: { ...reader.pin, ...change } })).toEqual(
        unknown,
      );
  });
});

it('rejects malformed pins and cancelled work without returning any evidence', async () => {
  const { reader, proof } = await run('direct');
  const read = vi.fn(reader.read);
  for (const change of [
    { sha256: 'not-a-digest' },
    { scopes: [] },
    { scopes: ['east', 'east'] },
    { references: [{ scope: 'foreign', occurrence: 'unknown' }] },
    { references: [...reader.pin.references, ...reader.pin.references] },
  ]) {
    expect(await readFindingProof({ ...reader, read, pin: { ...reader.pin, ...change } })).toEqual(
      unknown,
    );
  }
  expect(read).not.toHaveBeenCalled();
  const abort = new AbortController();
  expect(
    await readFindingProof(
      {
        ...reader,
        read() {
          abort.abort();
          return proof.record;
        },
      },
      'answer',
      abort.signal,
    ),
  ).toEqual(unavailable);
});

it('does not share mutable objects across calls', async () => {
  const { reader } = await run('direct');
  const first = await readFindingProof(reader);
  expect(first.status).toBe('recorded');
  if (first.status === 'recorded') Object.assign(first.facts, { answer: 'invented' });
  expect(await readFindingProof(reader)).toMatchObject({ facts: { answer: 'found' } });
});

it('stops on cancellation during storage or the last permission check', async () => {
  const { reader } = await run('direct');
  const pending = new AbortController();
  const request = readFindingProof(
    { ...reader, read: () => new Promise<string>(() => undefined) },
    'answer',
    pending.signal,
  );
  pending.abort();
  expect(await request).toEqual(unavailable);
  const revoked = new AbortController();
  let opened = false;
  const result = await readFindingProof(
    {
      ...reader,
      read(pin) {
        opened = true;
        return reader.read(pin);
      },
      authorize(ref) {
        if (opened && ref.occurrence) revoked.abort();
        return true;
      },
    },
    'answer',
    revoked.signal,
  );
  expect(revoked.signal.aborted).toBe(true);
  expect(result).toEqual(unavailable);
});
