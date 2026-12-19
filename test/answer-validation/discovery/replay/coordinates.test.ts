import { expect, it } from 'vitest';
import { readFindingProof } from '../../../../src/answer-validation/discovery/replay/read.js';
import { sha256Hex } from '../../../../src/lib/sha256.js';
import { run, walk } from './fixture.js';

it('joins a repeated stage to its own native commit, independent of traversal order', async () => {
  const { reader } = await run('recovered');
  const steps = await walk(reader);
  expect(steps[0].commitIdx).toBe(17);
  expect(
    steps
      .filter((s) => s.stage === 'read')
      .map((s) => s.commitIdx)
      .sort((a, b) => a! - b!),
  ).toEqual([4, 11]);
});

it('leaves old proofs unindexed and refuses partial or inconsistent coordinates', async () => {
  const { reader, proof } = await run('direct');
  const packet = JSON.parse(proof.record);
  const reopen = () => {
    const record = JSON.stringify(packet);
    return readFindingProof({
      ...reader,
      pin: { ...reader.pin, sha256: sha256Hex(record) },
      read: () => record,
    });
  };
  packet.rows[1].commitIdx = 0;
  expect(await reopen()).toMatchObject({ status: 'unknown' });
  delete packet.rows[1].commitIdx;
  expect(await reopen()).toMatchObject({ status: 'unknown' });
  for (const row of packet.rows) delete row.commitIdx;
  const old = await reopen();
  expect(old.status).toBe('recorded');
  expect(old).not.toHaveProperty('commitIdx');
});
