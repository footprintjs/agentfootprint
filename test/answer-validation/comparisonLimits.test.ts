import { describe, expect, it } from 'vitest';
import { Agent, type AnswerCheck } from '../../src/index.js';
import { recordRun, assessAnswer } from '../../src/observe.js';
import { mock } from '../../src/providers.js';
import {
  assessmentDataFrom,
  assessmentDataOf,
  standingLineOf,
} from '../../src/core/agent/assessment/compose.js';
import {
  executeAnswerValidation,
  resolveAnswerValidation,
} from '../../src/answer-validation/validate.js';
import { draftCredit } from '../../src/answer-validation/scope/coverage.js';

function compare(
  path: string,
  whole = false,
  shows: 'support' | 'no-disagreement' = 'support',
): AnswerCheck {
  return {
    id: 'check-' + path,
    disposition: 'checked-pass',
    path,
    comparedWith: { record: 'private-source', shows, ...(whole && { whole: true as const }) },
  };
}

const values = (n: number) => Array.from({ length: n }, (_, i) => i);
const rows = (n: number) => values(n).map((i) => compare('/list/' + i));
const parser = { parse: (value: unknown) => value };
function options(checks: AnswerCheck[], maxChecks: number) {
  return { id: 'fixture', version: '1', limits: { maxChecks }, validate: () => ({ checks }) };
}

async function capture(answer: unknown, checks: AnswerCheck[], maxChecks = 100) {
  const content = JSON.stringify(answer);
  const agent = Agent.create({
    model: 'offline',
    provider: mock({ reply: content, thinkingMs: 0, chunkDelayMs: 0 }),
  })
    .outputSchema(parser)
    .answerValidation(options(checks, maxChecks))
    .answerLayer()
    .build();
  const recorder = recordRun(agent);
  try {
    expect(await agent.run('List the readings.')).toBe(content);
    const live = await agent.assessment();
    const saved = JSON.parse(JSON.stringify(recorder.toRecording()));
    const replay = assessAnswer(saved);
    const data = assessmentDataOf(replay);
    expect(assessmentDataOf(live!)).toEqual(data);
    const turn = saved.events.find(
      (e: { type: string }) => e.type === 'agentfootprint.agent.turn_end',
    );
    expect(turn.payload.answerAssessment).toEqual(data);
    expect(assessmentDataFrom(turn.payload.answerAssessment)).toEqual(data);
    expect(
      saved.events.find((e: { type: string }) => e.type === 'agentfootprint.answer.assessed')
        .payload,
    ).toMatchObject(data);
    return { saved, data, report: saved.snapshot.sharedState.answerValidation };
  } finally {
    recorder.stop();
    await agent.shutdown();
  }
}

describe('The comparison record can establish the full answer again after JSON replay', () => {
  it.each([132, 240])('keeps a single whole comparison for %i values', async (n) => {
    const { data, report, saved } = await capture({ list: values(n) }, [compare('/list', true)]);
    expect(data.standing).toBe('known');
    expect(report.comparisons.paths).toEqual([{ checkIndex: 0, container: true }]);
    expect(report.comparisons.truncated).toBe(false);
    delete report.checks[0].comparison.whole;
    expect(assessAnswer(saved).standing).toBe('not-assessed');
    report.checks[0].comparison.whole = true;
    delete report.comparisons.paths[0].container;
    expect(assessAnswer(saved).standing).toBe('not-assessed');
  });

  // Unversioned receipts from the original reader. The seal covered the
  // prefix but did not bind truncation, even for a cut before the 128th leaf.
  it.each([
    [
      'entry cap',
      { list: values(129) },
      rows(128),
      '7ab8422b1583209757df8e78625f4f1475611c2936747c74fbd7b400fe7563cd',
    ],
    [
      'pointer length',
      { a: 1, ['z'.repeat(256)]: 2 },
      [compare('/a')],
      '8139945d34c61b5d4d79e588a9b5429a9833a4ec17e9beaa62848cd1a11604c8',
    ],
  ] as const)('never promotes a legacy prefix cut by %s', async (_name, answer, checks, digest) => {
    const { report, saved } = await capture(answer, [...checks], 128);
    const { paths, truncated } = report.comparisons;
    expect(truncated).toBe(true);
    report.comparisons = { subject: 'draft', paths, truncated, digest };
    expect(assessAnswer(saved).standing).toBe('not-assessed');
    report.comparisons.truncated = false;
    expect(assessAnswer(saved).standing).toBe('not-assessed');
    report.comparisons.version = 2;
    expect(assessAnswer(saved).standing).toBe('not-assessed');
  });

  it('preserves an earlier positive label without using it to prove completeness', async () => {
    const { report, saved } = await capture({ list: values(128) }, rows(128), 128);
    report.comparisons = {
      subject: 'draft',
      paths: report.comparisons.paths,
      truncated: false,
      digest: 'f8ba21ca844ae1363a909808f58971406765cb31e5f58f3b28deb77ad1be25f0',
    };
    expect(assessAnswer(saved)).toMatchObject({
      standing: 'not-assessed',
      original: { standing: 'known', ruleVersion: 2 },
    });
  });

  it('requires the new seal version on a complete comparison', async () => {
    const { report, saved } = await capture({ list: [0, 1] }, rows(2));
    expect(report.comparisons.version).toBe(2);
    delete report.comparisons.version;
    expect(assessAnswer(saved).standing).toBe('not-assessed');
  });

  it.each(['checked-fail', 'unreachable', 'missing', 'redirected'])(
    'rejects a stale whole verdict beside a %s child',
    async (edit) => {
      const { report, saved, data } = await capture({ list: values(132) }, [
        compare('/list', true),
        compare('/list/0'),
      ]);
      expect(data.standing).toBe('known');
      if (edit === 'missing') report.checks.pop();
      else if (edit === 'redirected') report.checks[1].path = '/other';
      else report.checks[1].disposition = edit;
      expect(assessAnswer(saved).standing).toBe('not-assessed');
    },
  );

  it('cannot add an unseen field by redirecting a second supporting comparison', async () => {
    const { saved, report } = await capture({ x: 1, y: 0 }, [
      compare('/x'),
      compare('/y'),
      { ...compare('/x'), id: 'second' },
    ]);
    expect(assessAnswer(saved).support?.scope?.fields[0].checkIndexes).toEqual([0, 2]);
    report.checks[2].path = '/unseen';
    expect(assessAnswer(saved).standing).toBe('not-assessed');
    expect(assessAnswer(saved).support).toBeUndefined();
  });

  it('can omit a display label but cannot change its source', async () => {
    const { report, saved } = await capture({ x: 1 }, [compare('/x')]);
    delete report.checks[0].supportSource;
    expect(assessAnswer(saved).standing).toBe('known');
    expect(assessAnswer(saved).support?.scope).toBeUndefined();
    report.checks[0].supportSource = 'served';
    expect(assessAnswer(saved).standing).toBe('not-assessed');
  });

  it('cannot label a container as a supported scalar', async () => {
    const { saved, report } = await capture({ list: [1] }, [compare('/list', true)]);
    report.checks[0].supportSource = 'application';
    expect(assessAnswer(saved).support?.scope).toBeUndefined();
  });

  it.each([false, true])(
    'only walks paths beyond the pointer limit without a whole check, whole %s',
    async (whole) => {
      const { data, report } = await capture({ group: { ['a'.repeat(256)]: false } }, [
        compare('/group', whole),
      ]);
      expect(data.standing).toBe(whole ? 'known' : 'not-assessed');
      expect(report.comparisons.truncated).toBe(!whole);
      if (!whole)
        expect(standingLineOf(data, [], false)).toContain('comparison record was truncated');
    },
  );

  it.each([129, 200, 300])('keeps %i separate checks with maxChecks 300', async (n) => {
    const { data, report, saved } = await capture({ list: values(n) }, rows(n), 300);
    expect(data.standing).toBe('known');
    expect(report.comparisons.paths).toHaveLength(n);
    expect(report.comparisons.truncated).toBe(false);
    delete report.checks[n - 1].comparison;
    expect(assessAnswer(saved).standing).toBe('not-assessed');
  });

  it('does not grant a sibling the support of a whole comparison', async () => {
    const { data, report } = await capture({ list: values(240), hidden: false }, [
      compare('/list', true),
    ]);
    expect(data.standing).toBe('not-assessed');
    expect(report.comparisons.truncated).toBe(false);
    expect(report.comparisons.paths).toEqual([
      { checkIndex: 0, container: true },
      { positions: [1], unchecked: true },
    ]);
    expect(JSON.stringify(report.comparisons)).not.toContain('hidden');
  });

  it.each([false, true])(
    'uses stronger nested comparisons only where they cover, complete %s',
    async (all) => {
      const { data, report } = await capture({ group: { list: values(240), other: [0, false] } }, [
        compare('/group', true, 'no-disagreement'),
        compare('/group/list', true),
        compare('/group/other/0'),
        ...(all ? [compare('/group/other/1')] : []),
      ]);
      expect(data.standing).toBe(all ? 'known' : 'consistent');
      expect(report.comparisons.truncated).toBe(false);
      expect(report.comparisons.paths[0]).toEqual({ checkIndex: 1, container: true });
    },
  );

  it('keeps whole no-disagreement credit even with a stronger comparison for only one child', async () => {
    const { data } = await capture({ list: values(240) }, [
      compare('/list', true, 'no-disagreement'),
      compare('/list/0'),
    ]);
    expect(data.standing).toBe('consistent');
  });

  it.each([100, 300])('checks only three of 200, maxChecks %i', async (maxChecks) => {
    const { data, report } = await capture({ list: values(200) }, rows(3), maxChecks);
    expect(data.standing).toBe('not-assessed');
    expect(report.comparisons.truncated).toBe(maxChecks === 100);
    expect(report.comparisons.paths).toHaveLength(maxChecks === 100 ? 128 : 200);
    const line = standingLineOf(data, [], false);
    if (maxChecks === 100) {
      expect(data).toHaveProperty('comparisonsTruncated', true);
      expect(line).toContain('comparison record was truncated');
      expect(line).not.toContain('did not compare');
    } else {
      expect(data).not.toHaveProperty('comparisonsTruncated');
      expect(line).toContain('did not compare every value');
    }
  });

  it('does not let an edited truncation flag turn a fully checked prefix into proof of the draft', async () => {
    const { data, saved, report } = await capture({ list: values(301) }, rows(300), 300);
    expect(data.standing).toBe('not-assessed');
    expect(report.comparisons.paths).toHaveLength(300);
    expect(report.comparisons.truncated).toBe(true);
    report.comparisons.truncated = false;
    expect(assessAnswer(saved).standing).toBe('not-assessed');
  });

  it.each([1024, 1025])(
    'keeps an independent size limit even when all %i checks passed',
    async (n) => {
      const { report } = await executeAnswerValidation(
        JSON.stringify({ list: values(n) }),
        parser,
        resolveAnswerValidation(options(rows(n), 5000)),
        undefined,
        { conversationId: 'list' },
      );
      expect(report.status).toBe('passed');
      expect(report.comparisons?.paths).toHaveLength(1024);
      expect(report.comparisons?.truncated).toBe(n > 1024);
      expect(draftCredit(report)).toBe(n > 1024 ? undefined : 'support');
    },
  );
});
