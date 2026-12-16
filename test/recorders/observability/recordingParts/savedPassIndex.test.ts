import { expect, it } from 'vitest';
import {
  Agent,
  defineTool,
  inMemoryArtifacts,
  readInvocationModelInput,
} from '../../../../src/index.js';
import { mock } from '../../../../src/providers.js';
import { conversationRedaction } from '../../../../src/doors/security.js';
import { openSavedPassIndex, openSavedRecording, recordRun } from '../../../../src/observe.js';
import { counted, fileParts, fileWhole, SCOPE } from './helpers.js';

const message = 'PRIVATE_User_Body_s4zd';
async function scenario({
  packed = false,
  redact = false,
  mode = 'dynamic-whole-pass',
}: {
  packed?: boolean;
  redact?: boolean;
  mode?: 'dynamic-whole-pass' | 'dynamic' | 'dynamic-grouped';
} = {}) {
  const store = inMemoryArtifacts();
  const agent = Agent.create({
    provider: mock({
      replies: [{ toolCalls: [{ id: 'one', name: 'lookup', args: {} }] }, 'Done.'],
    }),
    model: 'mock',
    reactMode: mode,
    ...(redact && { redact: conversationRedaction() }),
  })
    .tool(
      defineTool({
        name: 'lookup',
        description: 'Check status',
        inputSchema: { type: 'object' },
        execute: () => 'Known.',
      }),
    )
    .build();
  const recorder = recordRun(agent);
  try {
    await agent.run({ message });
    const recording = recorder.toRecording();
    const filed = await fileParts(store, recording, { packed, targetBytes: 4096 });
    return { store, filed, recording };
  } finally {
    recorder.stop();
    await agent.shutdown();
  }
}
const yes = { authorized: () => true };
it.each([false, true])(
  'indexes native passes without loading the root, packed %s',
  async (packed) => {
    const { store, filed } = await scenario({ packed });
    const { artifacts, calls } = counted(store);
    const index = await openSavedPassIndex(artifacts, filed.index, yes);
    if (index.status !== 'ready') throw new Error(index.reason);
    expect(index.scope).toBe('partial');
    expect(index.passes).toHaveLength(2);
    expect(calls.get).toEqual([filed.index]);
    const baseline = await openSavedRecording(counted(store).artifacts, filed.index);
    if (baseline.status !== 'ready') throw new Error(baseline.reason);
    for (const [i, row] of index.passes.entries()) {
      calls.get.length = 0;
      const result = await index.readPass(JSON.parse(JSON.stringify(row)));
      if (result.status !== 'ready') throw new Error(result.reason);
      expect(result.scope).toBe('partial');
      expect(calls.get).toHaveLength(2);
      expect(calls.get).not.toContain(filed.base);
      expect(result.position.invocationPath).toEqual([row.passKey, row.modelKey]);
      expect(result.receipt?.basis.epoch).toBe(i + 1);
      const full = await readInvocationModelInput(baseline, result.position);
      if (full.status !== 'ready') throw new Error(full.reason);
      expect(result.receipt).toEqual(full.receipt);
      expect(result.view.gaps[0]?.gap).toBe('privacy-policy');
      expect({ ...result.view, gaps: result.view.gaps.slice(1) }).toEqual(full.view);
    }
  },
);
it('keeps served placeholders private without loading the root marker', async () => {
  const { store, filed } = await scenario({ redact: true });
  const index = await openSavedPassIndex(counted(store).artifacts, filed.index, yes);
  if (index.status !== 'ready') throw new Error(index.reason);
  for (const row of index.passes) {
    const result = await index.readPass(row);
    expect(JSON.stringify(result)).not.toContain(message);
  }
});
it('refuses a crossed selector, malformed address, expired permission or changed index before part fetch', async () => {
  const { store, filed } = await scenario();
  const { artifacts, calls } = counted(store);
  let allowed = true;
  const index = await openSavedPassIndex(artifacts, filed.index, { authorized: () => allowed });
  if (index.status !== 'ready') throw new Error(index.reason);
  const [first, second] = index.passes;
  calls.get.length = 0;
  for (const patch of [
    { engineRunId: 'wrong' },
    { passKey: second.passKey },
    { modelKey: second.modelKey },
    { indexDigest: 'wrong' },
    { extra: true },
    {
      get modelKey() {
        throw new Error('getter called');
      },
    },
  ]) {
    const selector = Object.defineProperties({ ...first }, Object.getOwnPropertyDescriptors(patch));
    await expect(index.readPass(selector)).resolves.toMatchObject({
      status: 'unavailable',
      reason: 'address-mismatch',
    });
  }
  allowed = false;
  await expect(index.readPass(first)).resolves.toMatchObject({ reason: 'not-authorized' });
  await expect(
    openSavedPassIndex(artifacts, filed.index, { authorized: () => allowed }),
  ).resolves.toMatchObject({ reason: 'not-authorized' });
  allowed = true;
  await store.delete(SCOPE, filed.index);
  await expect(index.readPass(first)).resolves.toMatchObject({ reason: 'index-changed' });
  expect(calls.get).toEqual([]);
});
it.each([1, 2])(
  'withholds selection when the grant is revoked after invocation fetch %d',
  async (drop) => {
    const { store, filed } = await scenario();
    let allowed = true,
      parts = 0;
    const source = counted(store, {
      data(r) {
        if (r.meta.ref !== filed.index && ++parts === drop) allowed = false;
        return r.data;
      },
    });
    const index = await openSavedPassIndex(source.artifacts, filed.index, {
      authorized: () => allowed,
    });
    if (index.status !== 'ready') throw new Error(index.reason);
    await expect(index.readPass(index.passes[0])).resolves.toEqual({
      status: 'unavailable',
      reason: 'not-authorized',
    });
    expect(parts).toBe(drop);
  },
);
it('never substitutes a different part or falls back to whole on missing or changed data', async () => {
  const { store, filed, recording } = await scenario();
  const whole = await fileWhole(store, recording);
  const source = counted(store, {
    data(r) {
      return r.meta.ref === filed.index ? r.data : 'changed';
    },
  });
  await expect(openSavedPassIndex(source.artifacts, whole, yes)).resolves.toMatchObject({
    reason: 'not-pass-index',
  });
  expect(source.calls.get).toEqual([]);
  const index = await openSavedPassIndex(source.artifacts, filed.index, yes);
  if (index.status !== 'ready') throw new Error(index.reason);
  await expect(index.readPass(index.passes[0])).resolves.toMatchObject({ reason: 'part-changed' });
  await store.delete(SCOPE, source.calls.get.at(-1)!);
  await expect(index.readPass(index.passes[0])).resolves.toMatchObject({ reason: 'part-missing' });
  expect(source.calls.get).not.toContain(filed.base);
});
it.each(['dynamic', 'dynamic-grouped'] as const)(
  'leaves %s recordings on their existing reader',
  async (mode) => {
    const { store, filed } = await scenario({ mode });
    const source = counted(store);
    await expect(openSavedPassIndex(source.artifacts, filed.index, yes)).resolves.toMatchObject({
      reason: 'not-pass-index',
    });
    expect(source.calls.get).toEqual([filed.index]);
  },
);
