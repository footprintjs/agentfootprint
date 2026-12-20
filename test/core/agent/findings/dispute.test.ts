import { describe, expect, it } from 'vitest';
import { Agent, UnsupportedValuesError, defineTool, servedAt } from '../../../../src/index.js';
import { FINDINGS_DATA_FRAME_PREFIX as prefix } from '../../../../src/lib/saidByPerson.js';
import type { LLMRequest, LLMResponse } from '../../../../src/provider-contract/types.js';
import { stripKey } from '../../../helpers/savedRecordDamage.js';

const message = 'Check the count and detail.';
const draft = { content: 'The count is 75.' };
const note = (predicate: string, value: unknown) => ({
  subject: { kind: 'sample', id: 'first' },
  predicate,
  value,
});
const tool = (id: string, name: string, extra = {}) => ({
  toolCalls: [{ id, name, args: { _findings: { basis: 'direct', ...extra } } }],
});
const first = [
  tool('read', 'lookup'),
  tool('next', 'detail', {
    previous: [
      {
        toolCallId: 'read',
        standing: 'fact',
        assertions: [note('count', 75), note('state', 'ready')],
      },
    ],
  }),
  draft,
];
const confirm = tool('again', 'confirm');
const wire = (request: LLMRequest) =>
  request.messages.find((m) => m.content.startsWith(prefix))!.content;

function setup(
  replies: readonly Partial<LLMResponse>[],
  reactMode: 'dynamic' | 'dynamic-grouped',
  serve: 'ledger-only' | 'ledger-and-facts' = 'ledger-and-facts',
  posture: 'guard' | 'rails' | 'assist' = 'rails',
  confirmation: object = { ok: true },
  resultsOnly = false,
) {
  const requests: LLMRequest[] = [];
  const tools: string[] = [];
  const provider = {
    name: 'scripted',
    async complete(request: LLMRequest): Promise<LLMResponse> {
      const reply = replies[requests.length];
      requests.push(JSON.parse(JSON.stringify(request)));
      if (!reply) throw new Error('Interrupted');
      return { content: '', toolCalls: [], usage: { input: 1, output: 1 }, ...reply };
    },
  };
  const build = Agent.create({ provider, model: 'mock', reactMode, maxIterations: 7 }).system(
    'Report the result.',
  );
  if (resultsOnly) build.resultsLayer();
  else
    build
      .inputsLayer({ declarationCorrection: 'once' })
      .findings({ answerAsk: 'quote-facts', argumentSources: true, serve })
      .namesAndNumbersFromEvidence({ posture, minDigits: 2 });
  for (const name of ['lookup', 'detail', 'confirm'])
    build.tool(
      defineTool({
        name,
        description: name,
        inputSchema: { type: 'object', properties: {} },
        execute() {
          tools.push(name);
          if (name === 'lookup') return { count: 72, state: 'ready' };
          return name === 'confirm' ? confirmation : { ok: true };
        },
      }),
    );
  const agent = build.build();
  return { agent, requests, tools };
}

function guarded(frame: string) {
  const data = JSON.parse(frame.slice(prefix.length));
  expect(data.review?.status).toBe('unsupported');
  expect(data.data.facts[0].assertions).toEqual([expect.objectContaining({ value: 'ready' })]);
  expect(data.data.facts[0].withheldAssertions).toBe(1);
  expect(frame).not.toContain('"value":75');
}

function replay({ agent, requests }: ReturnType<typeof setup>, at: number) {
  const saved = JSON.parse(JSON.stringify(agent.getSnapshot()!));
  const read = (snapshot: typeof saved) =>
    servedAt(snapshot, at)!.messages.requestOnly.find((m) => m.reason === 'findings-data')!.text;
  expect(read(saved)).toBe(wire(requests[at - 1]!));
  expect(read(stripKey(saved, 'evidenceUnsupported'))).not.toContain('"value":75');
}

for (const mode of ['dynamic', 'dynamic-grouped'] as const)
  describe(mode, () => {
    for (const serve of ['ledger-only', 'ledger-and-facts'] as const)
      it.each(['guard', 'rails'] as const)(
        serve + ' keeps unresolved notes out after the %s repair calls a tool',
        async (posture) => {
          const run = setup([...first, confirm, draft], mode, serve, posture);
          const answer = run.agent.run({ message });
          if (posture === 'rails') await expect(answer).rejects.toThrow(UnsupportedValuesError);
          else await expect(answer).resolves.toContain('Not sure');
          expect(run.requests).toHaveLength(5);
          expect(wire(run.requests[2]!)).toContain('"value":75');
          guarded(wire(run.requests[3]!));
          guarded(wire(run.requests[4]!));
          expect(
            run.requests.filter((r) => r.systemPrompt?.includes('A flag does not prove')),
          ).toHaveLength(1);
          if (posture === 'guard') {
            expect(JSON.stringify(run.agent.findings())).toContain('"value":75');
            replay(run, 5);
          }
          expect(run.tools).toEqual(['lookup', 'detail', 'confirm']);
        },
      );

    it('can still verify a new measurement without promoting the original note', async () => {
      const run = setup([...first, confirm, draft], mode, 'ledger-and-facts', 'rails', {
        count: 75,
      });
      await expect(run.agent.run({ message })).resolves.toBe(draft.content);
      guarded(wire(run.requests[4]!));
      replay(run, 5);
    });

    it.each([false, true])(
      'retains a dispute when the correction call completed = %s before interruption',
      async (completed) => {
        const before = setup(completed ? [...first, confirm] : first, mode);
        const error = await before.agent.run({ message }).catch((e) => e);
        const checkpoint = JSON.parse(JSON.stringify(error.checkpoint));
        expect(JSON.stringify(checkpoint.findingsLedger)).toContain('"value":75');
        const resumed = setup(completed ? [draft] : [confirm, draft], mode);
        await expect(resumed.agent.resumeOnError(checkpoint)).rejects.toThrow(
          UnsupportedValuesError,
        );
        expect(resumed.tools).toEqual(completed ? [] : ['confirm']);
        expect(resumed.requests).toHaveLength(completed ? 1 : 2);
        for (const r of resumed.requests) guarded(wire(r));
        expect(
          resumed.requests.filter((r) => r.systemPrompt?.includes('A flag does not prove')),
        ).toHaveLength(completed ? 0 : 1);
      },
    );
  });

async function crashCheckpoint() {
  const run = setup([...first, confirm], 'dynamic');
  const error = await run.agent.run({ message }).catch((e) => e);
  return JSON.parse(JSON.stringify(error.checkpoint));
}

it('rebuilds every resumed request from the saved flags without replaying the instruction or a business read', async () => {
  const checkpoint = await crashCheckpoint();
  const resumed = setup(
    [tool('again2', 'confirm'), { content: 'The count is 72.' }],
    'dynamic-grouped',
  );
  await expect(resumed.agent.resumeOnError(checkpoint)).resolves.toBe('The count is 72.');
  expect(resumed.requests).toHaveLength(2);
  for (const [i, request] of resumed.requests.entries()) {
    guarded(wire(request));
    expect(request.systemPrompt).not.toContain('A flag does not prove');
    replay(resumed, i + 1);
  }
  expect(resumed.tools).toEqual(['confirm']);
  const saved = resumed.agent.checkpoint()!;
  expect(saved.evidenceRecovery?.findingsReview?.binding).toBeDefined();
  expect(JSON.stringify(saved.evidenceRecovery)).not.toContain(draft.content);
  expect(saved.evidenceRecovery?.pending).toBeUndefined();
  expect(JSON.stringify(saved.findingsLedger)).toContain('"value":75');
  const fresh = setup([draft, { content: 'The count is 72.' }], 'dynamic');
  await fresh.agent.run({ message: 'Report the next count.', continueFrom: saved });
  expect(fresh.requests).toHaveLength(2);
  expect(fresh.requests[0]!.systemPrompt).not.toContain('A flag does not prove');
  expect(fresh.requests[1]!.systemPrompt).toContain('A flag does not prove');
});

it('retains an unknown view and spent allowance for older checkpoints that lack flags', async () => {
  const checkpoint = await crashCheckpoint();
  delete checkpoint.evidenceRecovery.findingsReview;
  const resumed = setup([draft], 'dynamic');
  await expect(resumed.agent.resumeOnError(checkpoint)).rejects.toThrow(UnsupportedValuesError);
  expect(resumed.requests).toHaveLength(1);
  const frame = wire(resumed.requests[0]!);
  expect(JSON.parse(frame.slice(prefix.length)).review.status).toBe('unavailable');
  expect(frame).not.toContain('"value":75');
});

it('rejects malformed and detached dispute carriers before executing anything', async () => {
  const checkpoint = await crashCheckpoint();
  const { findingsReview: review } = checkpoint.evidenceRecovery;
  for (const edit of [
    { binding: 'other' },
    { injected: true },
    { candidates: 0 },
    { lookedUp: 0 },
    { values: [] },
    { values: [{ value: 'REDACTED', shape: 'number' }] },
    { values: [{ value: '76', shape: 'number' }] },
    { values: [{ value: '7'.repeat(65), shape: 'number' }] },
    { values: [{ value: '75', shape: 'number', timeOnly: true }] },
    { values: Array(12).fill({ value: '75', shape: 'number' }) },
    { values: [{ value: '75', shape: 0 }] },
  ]) {
    const resumed = setup([draft], 'dynamic');
    const damaged = {
      ...checkpoint,
      evidenceRecovery: { revisionSpent: true, findingsReview: { ...review, ...edit } },
    };
    await expect(resumed.agent.resumeOnError(damaged)).rejects.toThrow(/evidenceRecovery/);
    expect(resumed.requests).toEqual([]);
    expect(resumed.tools).toEqual([]);
  }
});

it('refuses a valid mask copied onto different declarations, including the same number of rows', async () => {
  const checkpoint = await crashCheckpoint();
  checkpoint.findingsLedger.find(
    (row: { kind: string }) => row.kind === 'standing',
  ).assertions[0].value = 76;
  const resumed = setup([draft], 'dynamic');
  await expect(resumed.agent.resumeOnError(checkpoint)).rejects.toThrow(/evidenceRecovery/);
  expect(resumed.requests).toEqual([]);
});

it('keeps a spent repair across another interruption under a non-revising host', async () => {
  const checkpoint = await crashCheckpoint();
  const second = setup([tool('after', 'confirm')], 'dynamic-grouped', 'ledger-only', 'assist');
  const error = await second.agent.resumeOnError(checkpoint).catch((e) => e);
  guarded(wire(second.requests[0]!));
  const third = setup([draft], 'dynamic');
  await expect(
    third.agent.resumeOnError(JSON.parse(JSON.stringify(error.checkpoint))),
  ).rejects.toThrow(UnsupportedValuesError);
  expect(third.requests).toHaveLength(1);
  guarded(wire(third.requests[0]!));
});

it('withholds an unverified note even if the pending legacy instruction has been masked', async () => {
  const run = setup(first, 'dynamic');
  const error = await run.agent.run({ message }).catch((e) => e);
  const checkpoint = JSON.parse(JSON.stringify(error.checkpoint));
  delete checkpoint.evidenceRecovery.findingsReview;
  checkpoint.evidenceRecovery.pending.instruction = 'REDACTED';
  const resumed = setup([draft], 'dynamic');
  await expect(resumed.agent.resumeOnError(checkpoint)).rejects.toThrow(UnsupportedValuesError);
  const frame = wire(resumed.requests[0]!);
  expect(frame).not.toContain('"value":75');
  expect(JSON.parse(frame.slice(prefix.length)).review.status).toBe('unavailable');
});

it('retains the spent repair after a results-only host interrupts the same question', async () => {
  const checkpoint = await crashCheckpoint();
  const middle = setup([tool('after', 'confirm')], 'dynamic', 'ledger-only', 'assist', {}, true);
  const error = await middle.agent.resumeOnError(checkpoint).catch((e) => e);
  expect(middle.requests).toHaveLength(2);
  const saved = JSON.parse(JSON.stringify(error.checkpoint));
  expect(JSON.stringify(saved.findingsLedger)).toContain('"value":75');
  expect(saved.evidenceRecovery?.revisionSpent).toBe(true);
  const third = setup([draft], 'dynamic');
  await expect(third.agent.resumeOnError(saved)).rejects.toThrow(UnsupportedValuesError);
  expect(third.requests).toHaveLength(1);
  expect(wire(third.requests[0]!)).not.toContain('"value":75');
});
