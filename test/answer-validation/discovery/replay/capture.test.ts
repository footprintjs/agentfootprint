import { describe, expect, it, vi } from 'vitest';
import * as capture from '../../../../src/answer-validation/discovery/replay/capture.js';
import { readFindingProof } from '../../../../src/answer-validation/discovery/replay/read.js';
import { sha256Hex } from '../../../../src/lib/sha256.js';
import { run, walk } from './fixture.js';

// Perturb the actual producer inputs before a pin exists, not a handwritten model of the graph.
async function original() {
  const spy = vi.spyOn(capture, 'captureFindingProof');
  try {
    await run('recovered');
    const { snapshot, control } = spy.mock.calls[0][0];
    return {
      snapshot: { ...snapshot, commitLog: structuredClone(snapshot.commitLog) },
      control: structuredClone(control),
    };
  } finally {
    spy.mockRestore();
  }
}

describe('native proof admission', () => {
  it('joins a cumulative array by written occurrence even if its order changes', async () => {
    const input = await original();
    const commit = input.snapshot.commitLog.filter((c) => c.stageId === 'read')[1];
    commit.overwrite.attempts.reverse();
    const proof = capture.captureFindingProof(input)!;
    expect(proof.pin.references).toEqual([
      { scope: 'east', occurrence: 'private-result-1' },
      { scope: 'west', occurrence: 'private-result-2' },
    ]);
    const steps = await walk({ pin: proof.pin, read: () => proof.record, authorize: () => true });
    const west = steps.find((s) => s.facts.scope === 'west');
    expect(west?.facts.matches).toBe(96);
  });

  it.each([
    'wrong-run',
    'missing-decision',
    'missing-control',
    'lost-binding',
    'changed-decision',
    'wrong-delivery',
    'redacted',
    'changed-prior',
    'duplicate',
    'foreign',
    'count',
  ] as const)('refuses %s before sealing the record', async (mode) => {
    const input = await original();
    const commit = input.snapshot.commitLog.filter((c) => c.stageId === 'read')[1];
    const patch = commit.overwrite;
    switch (mode) {
      case 'wrong-run':
        input.control.capture = { ...input.control.capture!, runId: 'wrong' };
        break;
      case 'missing-decision':
        input.control.data.decisions.pop();
        break;
      case 'missing-control':
        delete input.control.data.controlDeps[commit.runtimeStageId];
        break;
      case 'lost-binding': {
        const bind = input.snapshot.commitLog[0];
        bind.trace = bind.trace.filter((row) => row.path !== 'revision');
        break;
      }
      case 'changed-decision':
        input.control.data.decisions[0].evidence!.rules[0].matched = false;
        break;
      case 'wrong-delivery':
        input.snapshot.commitLog.at(-1)!.overwrite.answer = 'withheld';
        break;
      case 'redacted':
        commit.redactedPaths.push('occurrence');
        break;
      case 'changed-prior':
        patch.attempts[0].matches = 77;
        break;
      case 'duplicate':
        patch.attempts[1].occurrence = patch.attempts[0].occurrence;
        break;
      case 'foreign':
        patch.occurrence = 'not-there';
        break;
      case 'count':
        patch.attempts[1].usable = -1;
        break;
    }
    expect(capture.captureFindingProof(input)).toBeUndefined();
  });

  it('checks the path to binding even when storage re-seals a graph with only one missing edge', async () => {
    const { proof, reader } = await run('direct');
    const packet = JSON.parse(proof.record);
    const plan = packet.rows.find((s: { stage: string }) => s.stage === 'plan');
    plan.parents = plan.parents.filter((e: { via: string }) => e.via !== 'revision');
    expect(plan.parents.length).toBeGreaterThan(0);
    const changed = JSON.stringify(packet);
    const answer = await readFindingProof({
      ...reader,
      pin: { ...reader.pin, sha256: sha256Hex(changed) },
      read: () => changed,
    });
    expect(answer).toEqual({ status: 'unknown', reason: 'incomplete-evidence' });
  });
});

it.each([
  'extra-field',
  'extra-link-property',
  'redirected-writer',
  'wrong-verdict',
  'invalid-count',
] as const)(
  'refuses a malformed producer even when the store pins its exact bytes (%s)',
  async (change) => {
    const { reader, proof } = await run('recovered');
    const packet = JSON.parse(proof.record);
    const last = packet.rows.at(-1);
    const result = packet.rows.find((row: { stage: string }) => row.stage === 'read');
    switch (change) {
      case 'extra-field':
        last.facts.privateArguments = 'hidden';
        break;
      case 'extra-link-property':
        last.parents[0].privateArguments = 'hidden';
        break;
      case 'redirected-writer':
        last.parents[0].step = packet.rows[0].id;
        break;
      case 'wrong-verdict':
        last.facts.answer = 'absent-in-scope';
        break;
      case 'invalid-count':
        result.facts.usable = 1_000_000;
        break;
    }
    const bytes = JSON.stringify(packet);
    const answer = await readFindingProof({
      ...reader,
      read: () => bytes,
      pin: { ...reader.pin, sha256: sha256Hex(bytes) },
    });
    expect(answer).toEqual({ status: 'unknown', reason: 'incomplete-evidence' });
  },
);
