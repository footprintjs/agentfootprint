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
  bare = false,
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
  if (bare)
    build
      .findings({ answerAsk: 'quote-facts', serve })
      .namesAndNumbersFromEvidence({ posture, minDigits: 2 });
  else if (resultsOnly) build.resultsLayer();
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

const right = { content: 'The count is 72.' };
const more = 'What count did you find?';
const savedOf = (run: ReturnType<typeof setup>) =>
  JSON.parse(JSON.stringify(run.agent.checkpoint()));

for (const mode of ['dynamic', 'dynamic-grouped'] as const)
  for (const serve of ['ledger-only', 'ledger-and-facts'] as const)
    it.each(['guard', 'rails'] as const)(
      mode + ' ' + serve + ' keeps disputes on a new question, without spending its %s retry',
      async (posture) => {
        const original = setup([...first, right], mode, serve, posture);
        await expect(original.agent.run({ message })).resolves.toBe(right.content);
        const saved = savedOf(original);
        const priorRows = structuredClone(saved.findingsLedger);
        const next = setup([draft, right], mode, serve, posture);
        await expect(next.agent.run({ message: more, continueFrom: saved })).resolves.toBe(
          right.content,
        );
        expect(next.requests).toHaveLength(2);
        guarded(wire(next.requests[0]!));
        guarded(wire(next.requests[1]!));
        expect(next.requests[0]!.systemPrompt).not.toContain('A flag does not prove');
        expect(next.requests[1]!.systemPrompt).toContain('A flag does not prove');
        expect(next.tools).toEqual([]);
        expect(savedOf(next).findingsLedger.slice(0, priorRows.length)).toEqual(priorRows);
        const snapshot = JSON.parse(JSON.stringify(next.agent.getSnapshot()));
        for (const index of [1, 2]) {
          const frame = (data: typeof snapshot) =>
            servedAt(data, index)!.messages.requestOnly.find((m) => m.reason === 'findings-data')!
              .text;
          expect(frame(snapshot)).toBe(wire(next.requests[index - 1]!));
          expect(frame(stripKey(snapshot, 'findingsDisputes'))).not.toContain('"value":75');
        }
      },
    );

it('keeps a dispute past an unchallenged question and a subsequent crash, then starts clean in a new session', async () => {
  const original = setup([...first, right], 'dynamic');
  await original.agent.run({ message });
  const second = setup([right], 'dynamic-grouped');
  await second.agent.run({ message: more, continueFrom: savedOf(original) });
  const checkpoint = savedOf(second);
  expect(checkpoint.evidenceRecovery).toBeUndefined();
  const third = setup([confirm], 'dynamic');
  const error = await third.agent.run({ message: more, continueFrom: checkpoint }).catch((e) => e);
  const recovered = setup([right, { content: 'Hello.' }], 'dynamic-grouped');
  await recovered.agent.resumeOnError(JSON.parse(JSON.stringify(error.checkpoint)));
  for (const call of [...second.requests, ...third.requests, ...recovered.requests])
    guarded(wire(call));
  await recovered.agent.run({ message: 'New session.' });
  const fresh = JSON.parse(wire(recovered.requests[1]!).slice(prefix.length));
  expect(fresh.review).toBeUndefined();
  expect(fresh.data.facts).toEqual([]);
});

it.each(['count', 'capacity'])(
  'allows an independent later observation of 75 for %s',
  async (predicate) => {
    const original = setup([...first, right], 'dynamic');
    await original.agent.run({ message });
    const again = tool('check', 'detail', {
      previous: [{ toolCallId: 'again', standing: 'fact', assertions: [note(predicate, 75)] }],
    });
    const next = setup([confirm, again, draft], 'dynamic-grouped', 'ledger-and-facts', 'rails', {
      [predicate]: 75,
    });
    await expect(next.agent.run({ message: more, continueFrom: savedOf(original) })).resolves.toBe(
      draft.content,
    );
    const observed = JSON.parse(wire(next.requests[2]!).slice(prefix.length)).data;
    expect(
      observed.facts.map((row: { toolCallId: string; assertions: { value: unknown }[] }) => [
        row.toolCallId,
        row.assertions.map((a) => a.value),
      ]),
    ).toEqual([
      ['read', ['ready']],
      ['again', [75]],
    ]);
    expect(observed.conflicts).toEqual([]);
    expect(next.tools).toEqual(['confirm', 'detail']);
  },
);

it.each([75, '75'])(
  'retains the original dispute when the same tool occurrence gets %j again',
  async (value) => {
    const original = setup([...first, right], 'dynamic');
    await original.agent.run({ message });
    const repeat = tool('rewrite', 'detail', {
      previous: [
        {
          toolCallId: 'read',
          standing: 'fact',
          assertions: [note('count', value), note('state', 'ready')],
        },
      ],
    });
    const next = setup([repeat, right], 'dynamic');
    await next.agent.run({ message: more, continueFrom: savedOf(original) });
    guarded(wire(next.requests[1]!));
  },
);

it('reads the previous release flags and fails closed when an old spent repair has no flags', async () => {
  const original = setup([...first, right], 'dynamic');
  await original.agent.run({ message });
  const saved = savedOf(original);
  delete saved.findingsDisputes;
  delete saved.findingsDisputeBinding;
  const next = setup([right], 'dynamic-grouped');
  await next.agent.run({ message: more, continueFrom: saved });
  guarded(wire(next.requests[0]!));
  delete saved.evidenceRecovery.findingsReview;
  const older = setup([right], 'dynamic');
  await older.agent.run({ message: more, continueFrom: saved });
  const frame = JSON.parse(wire(older.requests[0]!).slice(prefix.length));
  expect(frame.review.status).toBe('unavailable');
  expect(frame.data.facts).toEqual([]);
  expect(JSON.stringify(older.agent.findings())).toContain('"value":75');
  const third = setup([right], 'dynamic-grouped');
  await third.agent.run({ message: more, continueFrom: savedOf(older) });
  expect(JSON.parse(wire(third.requests[0]!).slice(prefix.length))).toMatchObject({
    review: { status: 'unavailable' },
    data: { facts: [], conflicts: [], contingent: [] },
  });
});

it('rejects a mixed, clipped, redirected or unreadable dispute before any provider request', async () => {
  const original = setup([...first, right], 'dynamic');
  await original.agent.run({ message });
  const second = setup([right], 'dynamic-grouped');
  await second.agent.run({ message: more, continueFrom: savedOf(original) });
  const cp = savedOf(second);
  const { findingsDisputes: marker } = cp;
  const mixed = savedOf(original);
  const dropped = structuredClone(cp);
  delete dropped.findingsDisputes;
  const tampered = structuredClone(cp);
  tampered.findingsLedger[marker.cuts[0].index].assertions.reverse();
  let reads = 0;
  for (const damaged of [
    dropped,
    {
      ...cp,
      findingsDisputes: mixed.findingsDisputes,
      findingsDisputeBinding: mixed.findingsDisputeBinding,
    },
    { ...cp, findingsDisputes: { ...marker, cuts: [] } },
    { ...cp, findingsDisputes: 'REDACTED' },
    tampered,
    Object.defineProperty({ ...cp }, 'findingsDisputes', {
      enumerable: true,
      get() {
        reads++;
        return marker;
      },
    }),
  ]) {
    const next = setup([right], 'dynamic');
    await expect(next.agent.run({ message: more, continueFrom: damaged })).rejects.toThrow(
      /findingsDisputes|enumerable data property/,
    );
    expect(next.requests).toHaveLength(0);
  }
  expect(reads).toBe(0);
});

it('does not revive a sibling when the tool result disappears or its occurrence changes', async () => {
  const original = setup([...first, right], 'dynamic');
  await original.agent.run({ message });
  for (const drop of [true, false]) {
    const saved = savedOf(original);
    if (drop)
      saved.history = saved.history.filter(
        (item: LLMRequest['messages'][number]) => item.toolCallId !== 'read',
      );
    else
      saved.history.find(
        (item: LLMRequest['messages'][number]) => item.toolCallId === 'read',
      ).callOccurrenceKey = [9, 8, 7, 6, 0];
    const next = setup([{ content: 'I cannot confirm.' }], 'dynamic');
    await next.agent.run({ message: more, continueFrom: saved });
    const frame = JSON.parse(wire(next.requests[0]!).slice(prefix.length));
    expect(frame.data.facts).toEqual([]);
    expect(frame.review.status).toBe('unavailable');
  }
});

it.each(['before', 'during', 'on-answer', 'on-crash'] as const)(
  'keeps an old read disputed when the note was made %s the repair',
  async (when) => {
    const previous = [
      {
        toolCallId: 'read',
        standing: 'fact',
        assertions: [note('count', '75'), note('state', 'ready')],
      },
    ];
    const repair = tool('repair', 'confirm', { previous });
    const reassert = { content: 'The count is 72. ' + JSON.stringify({ _findings: { previous } }) };
    const steps = when === 'before' ? first : [first[0]!, tool('next', 'detail'), draft];
    const replies =
      when === 'on-answer' ? [reassert] : when === 'on-crash' ? [repair] : [repair, right];
    const run = setup([...steps, ...replies], 'dynamic');
    let checkpoint;
    if (when === 'on-crash') {
      const error = await run.agent.run({ message }).catch((e) => e);
      checkpoint = JSON.parse(JSON.stringify(error.checkpoint));
    } else {
      await run.agent.run({ message });
      checkpoint = savedOf(run);
    }
    expect(JSON.stringify(checkpoint.findingsLedger)).toContain('"value":"75"');
    const next = setup([right], 'dynamic-grouped');
    await next.agent.run({ message: more, continueFrom: checkpoint });
    guarded(wire(next.requests[0]!));
  },
);

it('does not misread modern omissions as the legacy system notes when the saved layout is missing', async () => {
  const run = setup([...first, right], 'dynamic');
  await run.agent.run({ message });
  const next = setup([right], 'dynamic-grouped');
  await next.agent.run({ message: more, continueFrom: savedOf(run) });
  const snapshot = JSON.parse(JSON.stringify(next.agent.getSnapshot()));
  const missing = stripKey(snapshot, 'findingsLayout');
  for (const damaged of [missing, stripKey(missing, 'findingsContextBytes')]) {
    const view = servedAt(damaged, 1)!;
    expect(view.system.text).not.toContain('count = 75');
    expect(view.gaps.some((g) => g.gap === 'findings-layout')).toBe(true);
  }
});

it.each([
  [true, false],
  [false, false],
  [true, true],
  [false, true],
])(
  'admits a fresh reading taken by the repair, with basis = %s and crash = %s',
  async (basis, crash) => {
    const call = basis ? confirm : { toolCalls: [{ id: 'again', name: 'confirm', args: {} }] };
    const observation = tool('finish', 'detail', {
      previous: [{ toolCallId: 'again', standing: 'fact', assertions: [note('count', 75)] }],
    });
    let run = setup(
      crash ? [...first, call] : [...first, call, observation, draft],
      'dynamic',
      'ledger-and-facts',
      'rails',
      { count: 75 },
    );
    if (crash) {
      const error = await run.agent.run({ message }).catch((e) => e);
      run = setup([observation, draft], 'dynamic-grouped');
      await expect(
        run.agent.resumeOnError(JSON.parse(JSON.stringify(error.checkpoint))),
      ).resolves.toBe(draft.content);
    } else await expect(run.agent.run({ message })).resolves.toBe(draft.content);
    const next = setup([draft], 'dynamic-grouped');
    await expect(next.agent.run({ message: more, continueFrom: savedOf(run) })).resolves.toBe(
      draft.content,
    );
    const facts = JSON.parse(wire(next.requests[0]!).slice(prefix.length)).data.facts;
    expect(
      facts.map((row: { toolCallId: string; assertions: { value: unknown }[] }) => [
        row.toolCallId,
        row.assertions.map((a) => a.value),
      ]),
    ).toEqual([
      ['read', ['ready']],
      ['again', [75]],
    ]);
  },
);

it('remembers the result boundary after a crash before the very first declaration', async () => {
  const bare = (replies: readonly Partial<LLMResponse>[]) =>
    setup(replies, 'dynamic', 'ledger-and-facts', 'rails', { count: 75 }, false, true);
  const run = bare([
    { toolCalls: [{ id: 'read', name: 'lookup', args: {} }] },
    draft,
    { toolCalls: [{ id: 'again', name: 'confirm', args: {} }] },
  ]);
  const error = await run.agent.run({ message }).catch((e) => e);
  const saved = JSON.parse(JSON.stringify(error.checkpoint));
  expect(saved.findingsLedger).toBeUndefined();
  const previous = ['read', 'again'].map((toolCallId) => ({
    toolCallId,
    standing: 'fact',
    assertions: [note('count', 75)],
  }));
  const resumed = bare([tool('finish', 'detail', { previous }), draft]);
  await expect(resumed.agent.resumeOnError(saved)).resolves.toBe(draft.content);
  const next = bare([draft]);
  await expect(next.agent.run({ message: more, continueFrom: savedOf(resumed) })).resolves.toBe(
    draft.content,
  );
  const facts = JSON.parse(wire(next.requests[0]!).slice(prefix.length)).data.facts;
  expect(facts.map((row: { toolCallId: string }) => row.toolCallId)).toEqual(['again']);
});

it('does not mistake missing flags after an interruption under a results-only host for a non-lexical retry', async () => {
  const run = setup([tool('read', 'lookup'), tool('next', 'detail'), draft], 'dynamic');
  const stopped = await run.agent.run({ message }).catch((e) => e);
  const checkpoint = JSON.parse(JSON.stringify(stopped.checkpoint));
  expect(checkpoint.evidenceRecovery.findingsReview.values[0].value).toBe('75');
  const middle = setup([tool('after', 'confirm')], 'dynamic', 'ledger-only', 'assist', {}, true);
  const error = await middle.agent.resumeOnError(checkpoint).catch((e) => e);
  const saved = JSON.parse(JSON.stringify(error.checkpoint));
  expect(saved.evidenceRecovery?.revisionSpent).toBe(true);
  expect(saved.evidenceRecovery.findingsReview).toBeUndefined();
  const previous = [{ toolCallId: 'read', standing: 'fact', assertions: [note('count', 75)] }];
  const third = setup([tool('late', 'detail', { previous }), right], 'dynamic');
  await expect(third.agent.resumeOnError(saved)).resolves.toBe(right.content);
  const final = savedOf(third);
  expect(JSON.stringify(final.findingsLedger)).toContain('"value":75');
  const next = setup([right], 'dynamic');
  await next.agent.run({ message: more, continueFrom: final });
  for (const frame of [wire(third.requests[1]!), wire(next.requests[0]!)]) {
    expect(frame).not.toContain('"value":75');
    expect(JSON.parse(frame.slice(prefix.length)).review.status).toBe('unavailable');
  }
});
