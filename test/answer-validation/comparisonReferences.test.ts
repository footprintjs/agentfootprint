import { expect, it } from 'vitest';
import { Agent, inMemoryArtifacts } from '../../src/index.js';
import { mock } from '../../src/providers.js';
import { recordRun, assessAnswer } from '../../src/observe.js';
import { draftCredit } from '../../src/answer-validation/scope/coverage.js';

it('keeps a verified whole list when its diagnostic references alone cross 8 KiB', async () => {
  const identity = { conversationId: 'reference-check' };
  const kind = 'dataset/rows';
  const store = inMemoryArtifacts({ retention: { maxCountPerScope: 500 } });
  const refs: string[] = [];
  for (let reading = 0; reading < 300; reading++) {
    const { meta } = await store.put(identity, {
      kind,
      mediaType: 'application/json',
      data: { reading },
      digest: 'sha-256',
    });
    refs.push(meta.ref);
  }
  const reply = JSON.stringify({ list: refs.map((_, i) => i) });
  const agent = Agent.create({
    model: 'offline',
    provider: mock({ reply, thinkingMs: 0, chunkDelayMs: 0 }),
    artifacts: { store },
  })
    .outputSchema({ parse: (v) => v })
    .answerValidation<{ list: number[] }>({
      id: 'readings',
      version: '1',
      mode: 'enforce',
      limits: { maxReads: refs.length },
      async validate(candidate, context) {
        const actual = [];
        for (const ref of refs) {
          const record = await context.artifacts.resolve(ref, { kind });
          if (!record.ok) throw Error(record.reason);
          actual.push((record.record.data as { reading: number }).reading);
        }
        return {
          checks: [
            {
              id: 'whole',
              path: '/list',
              comparedWith: { record: 'table', shows: 'support', whole: true },
              disposition:
                JSON.stringify(actual) === JSON.stringify(candidate.list)
                  ? 'checked-pass'
                  : 'checked-fail',
              evidenceRefs: refs,
            },
          ],
        };
      },
    })
    .build();
  const recorder = recordRun(agent, { boundaryDetail: 'lean', contextShapes: false });
  try {
    expect(await agent.run({ message: 'Check the list', identity })).toBe(reply);
    const report = agent.answerValidation()!;
    expect(report.resolvedRefs).toHaveLength(300);
    expect(Buffer.byteLength(JSON.stringify(report.checks[0]))).toBeGreaterThan(8192);
    expect(report.comparisons?.paths).toHaveLength(1);
    expect((await agent.assessment())?.standing).toBe('known');
    const saved = JSON.parse(JSON.stringify(recorder.toRecording()));
    expect(assessAnswer(saved).standing).toBe('known');
    const copy = saved.snapshot.sharedState.answerValidation;
    copy.checks[0].comparison.extra = 'x'.repeat(8192);
    expect(draftCredit(copy)).toBeUndefined();
    delete copy.checks[0].comparison.extra;
    expect(draftCredit(copy)).toBe('support');
    copy.checks[0].path = '/unrelated';
    expect(draftCredit(copy)).toBeUndefined();
  } finally {
    recorder.stop();
    await agent.shutdown();
  }
});
