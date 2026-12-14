import { expect, it } from 'vitest';
import {
  Agent,
  defineTool,
  inMemoryArtifacts,
  isPaused,
  pauseHere,
  readInvocationModelInput,
  type RecordedModelCall,
} from '../../../../src/index.js';
import { Sequence } from '../../../../src/core-flow/Sequence.js';
import { conversationRedaction } from '../../../../src/doors/security.js';
import { openSavedRecording, recordRun, type Recording } from '../../../../src/observe.js';
import { mock } from '../../../../src/providers.js';
import { RECEIPT_KEY } from '../../../../src/time-travel/index.js';
import { keyedFold } from '../../../../src/time-travel/keyedFold.js';
import { counted, fileParts, fileWhole } from './helpers.js';

const INPUT = 'private-synthetic-question';
const RELAY = 'private-synthetic-relay';
type Mode = 'dynamic' | 'dynamic-grouped';
type Coverage = 'first' | 'second' | 'none' | 'explicit-epoch';

function sequence(reactMode: Mode, coverage: Coverage, resume = false) {
  const policy = conversationRedaction(
    coverage === 'explicit-epoch' ? { fields: { [RECEIPT_KEY]: ['basis.epoch'] } } : undefined,
  );
  const first = Agent.create({
    model: 'mock',
    reactMode,
    provider: mock({
      replies: [{ toolCalls: [{ id: 'lookup-1', name: 'lookup', args: {} }] }, { content: RELAY }],
    }),
    ...(coverage === 'first' && { redact: policy }),
  })
    .tool(
      defineTool({
        name: 'lookup',
        description: 'Read a synthetic value.',
        inputSchema: { type: 'object', properties: {} },
        execute: () => {
          if (resume) pauseHere({ question: 'Continue?' });
          return RELAY;
        },
      }),
    )
    .build();
  const second = Agent.create({
    model: 'mock',
    reactMode,
    provider: mock({ reply: 'done' }),
    ...((coverage === 'second' || coverage === 'explicit-epoch') && { redact: policy }),
  }).build();
  return Sequence.create().step('first', first).step('second', second).build();
}

async function capture(mode: Mode, coverage: Coverage, resume = false) {
  const flow = sequence(mode, coverage, resume);
  const recorder = recordRun(flow);
  try {
    let output = await flow.run({ message: INPUT });
    if (resume) {
      if (!isPaused(output)) throw Error('The first member should have paused.');
      output = await flow.resume(JSON.parse(JSON.stringify(output.checkpoint)), RELAY);
    }
    expect(output).toBe('done');
    return recorder.toRecording();
  } finally {
    recorder.stop();
    await flow.shutdown();
  }
}

type NativeCall = {
  treeContext: {
    history: { runtimeStageId: string; overwrite: Record<string, unknown> }[];
    initialState?: Record<string, unknown>;
  };
};

function locate(recording: Recording) {
  const snapshot = recording.snapshot as {
    runId: string;
    subflowResults: Record<string, NativeCall>;
  };
  return recording.events.flatMap(({ type, meta }) => {
    if (type !== 'agentfootprint.stream.llm_start') return [];
    const origin = meta.sourcePosition;
    if (!origin || !meta.runtimeStageId) throw Error('Missing native call address.');
    // The recorder keeps events from the paused leg, but this snapshot belongs to the fresh executor.
    if (origin.engineRunId !== snapshot.runId) return [];
    const address: RecordedModelCall = {
      engineRunId: origin.engineRunId,
      logRunId: origin.logRunId,
      invocationPath: origin.drillPath,
      commitIdx: origin.committedThroughIdx + 1,
      runtimeStageId: meta.runtimeStageId,
    };
    const { treeContext } = snapshot.subflowResults[address.invocationPath.at(-1)!]!;
    const commit = treeContext.history[address.commitIdx]!;
    expect(commit.runtimeStageId).toBe(address.runtimeStageId);
    const fold = keyedFold(treeContext);
    const at = (key: string) => fold.valueAt(key, address.commitIdx);
    return [{ address, at, commit }];
  });
}

async function reopen(recording: Recording, layout: 'whole' | 'parts') {
  const store = inMemoryArtifacts();
  const ref =
    layout === 'whole'
      ? await fileWhole(store, recording)
      : (await fileParts(store, recording, { targetBytes: 4096 })).index;
  const saved = await openSavedRecording(counted(store).artifacts, ref);
  if (saved.status !== 'ready') throw Error('Missing saved Sequence.');
  return saved;
}

function privateValues(value: unknown) {
  const text = JSON.stringify(value);
  return [INPUT, RELAY].filter((marker) => text.includes(marker));
}

for (const mode of ['dynamic', 'dynamic-grouped'] as const) {
  it.each([
    { coverage: 'first', resume: false },
    { coverage: 'second', resume: false },
    { coverage: 'first', resume: true },
  ] as const)(
    mode +
      ' keeps each member’s receipt and withholds its content ($coverage policy, resume $resume)',
    async ({ coverage, resume }) => {
      const recording = await capture(mode, coverage, resume);
      expect(privateValues(recording)).toEqual([]);
      const calls = locate(recording);
      const epochs = resume ? [2, 1] : [1, 2, 1];
      expect(calls.map((c) => c.at('iteration'))).toEqual(epochs);
      expect(new Set(calls.map((c) => c.address.invocationPath[0])).size).toBe(2);
      for (const [index, { address, at }] of calls.entries()) {
        expect(at(RECEIPT_KEY)).toMatchObject({
          basis: { epoch: epochs[index], runId: address.engineRunId },
        });
      }
      if (mode === 'dynamic') {
        const later = calls.at(-1)!;
        expect(later.at('toolResourceOwner')).toMatchObject({
          version: 1,
          birth: { componentOrdinal: 2 },
          nextDispatch: 0,
        });
        // A resumed leg also carries the additional names marked before its pause.
        const { keys } = later.at('runRedaction') as { keys: string[] };
        expect(keys).toEqual(expect.arrayContaining(conversationRedaction().keys!));
        expect(keys).not.toContain('REDACTED');
      }
      for (const layout of ['whole', 'parts'] as const) {
        const saved = await reopen(recording, layout);
        for (const { address, at } of calls) {
          const result = await readInvocationModelInput(saved, address);
          if (result.status !== 'ready') throw Error(layout + ' ' + result.reason);
          expect(result.receipt).toEqual(at(RECEIPT_KEY));
          expect(privateValues(result)).toEqual([]);
          expect(result.view.gaps).toContainEqual(
            expect.objectContaining({ gap: 'privacy-policy' }),
          );
        }
      }
    },
  );
}

it('the same unarmed tool loop really carries both private values', async () => {
  const recording = await capture('dynamic', 'none');
  const saved = await reopen(recording, 'whole');
  const calls = locate(recording);
  expect(privateValues(await readInvocationModelInput(saved, calls[0]!.address))).toEqual([INPUT]);
  expect(privateValues(await readInvocationModelInput(saved, calls[2]!.address))).toEqual([RELAY]);
});

it('a policy explicitly withholding the epoch still refuses the later receipt', async () => {
  const recording = await capture('dynamic', 'explicit-epoch');
  const later = locate(recording).at(-1)!;
  expect(later.at(RECEIPT_KEY)).toMatchObject({ basis: { epoch: 'REDACTED' } });
  for (const layout of ['whole', 'parts'] as const) {
    const saved = await reopen(recording, layout);
    await expect(readInvocationModelInput(saved, later.address)).resolves.toEqual({
      status: 'unavailable',
      reason: 'unreadable-receipt',
    });
  }
});

it.each(['REDACTED', 2])('refuses a stored later receipt with epoch %s', async (epoch) => {
  const recording = structuredClone(await capture('dynamic', 'none'));
  const later = locate(recording).at(-1)!;
  const receipt = later.commit.overwrite[RECEIPT_KEY] as { basis: { epoch: unknown } };
  expect(receipt.basis.epoch).toBe(1);
  receipt.basis.epoch = epoch;
  for (const layout of ['whole', 'parts'] as const) {
    const saved = await reopen(recording, layout);
    await expect(readInvocationModelInput(saved, later.address)).resolves.toEqual({
      status: 'unavailable',
      reason: 'unreadable-receipt',
    });
  }
});

it('a covered Sequence still refuses a checkpoint stripped of its caller policy', async () => {
  const flow = sequence('dynamic', 'first', true);
  try {
    const paused = await flow.run({ message: INPUT });
    if (!isPaused(paused)) throw Error('Expected a pause.');
    const checkpoint = JSON.parse(JSON.stringify(paused.checkpoint));
    expect(checkpoint.sharedState.runRedaction).toBeDefined();
    delete checkpoint.sharedState.runRedaction;
    await expect(flow.resume(checkpoint, RELAY)).rejects.toMatchObject({
      name: 'ResumeRedactionError',
      reason: 'missing',
    });
  } finally {
    await flow.shutdown();
  }
});
