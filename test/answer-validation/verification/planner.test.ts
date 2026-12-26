import { describe, expect, it } from 'vitest';
import {
  Agent,
  observationVerification,
  planAnswerVerification,
  type VerificationCatalog,
  type VerificationRequest,
} from '../../../src/index.js';
import { mock } from '../../../src/providers.js';
import { answerDelivery } from '../../../src/doors/observe.js';
import { recordRun, assessAnswer } from '../../../src/observe.js';

const question = 'What were the latest and peak latencies?';
const checks = ['latest', 'peak'].map((id) => ({
  id,
  kind: 'value',
  scope: id,
  path: '/' + id,
  contract: 'ordered',
}));
const catalog: VerificationCatalog = {
  goals: checks.map((check) => ({ id: check.id, checks: [check] })),
  questions: [{ text: question, goals: ['latest', 'peak'] }],
  setup: {
    task: 'series',
    revision: 'snapshot-1',
    allowed: () => true,
    routes: checks.map(({ kind, scope, contract }) => ({
      task: 'series',
      kind,
      scope,
      contract,
      timeoutMs: 500,
      verifier: scope + '@1',
    })),
    verifiers: checks.map(({ scope }) => ({
      key: scope + '@1',
      shows: 'support',
      reasons: ['equal', 'mismatch'],
      compare: ({ value, evidence }) => {
        const rows = evidence.data as number[];
        return value === (scope === 'peak' ? Math.max(...rows) : rows.at(-1))
          ? { disposition: 'checked-pass', reason: 'equal' }
          : { disposition: 'checked-fail', reason: 'mismatch' };
      },
    })),
    read: () => ({ revision: 'snapshot-1', occurrence: 'call7', data: [40, 110, 65] }),
    admit({ obligation, value }, row) {
      return (
        (value === (obligation.id === 'peak' ? 110 : 65)) === (row.disposition === 'checked-pass')
      );
    },
    base: {
      id: 'valid',
      version: '1',
      mode: 'enforce',
      validate: () => ({ checks: [{ id: 'valid', disposition: 'checked-pass' }] }),
    },
  },
};
const request = { source: 'question', text: question } as const;
describe('verification request', () => {
  it.each([
    { source: 'question', text: question + ' What about yesterday?' },
    { source: 'model-proposed', goals: ['latest'] },
    { source: 'app', goals: ['unregistered'] },
    { source: 'app', goals: ['latest', 'latest'] },
    { source: 'app', goals: [] },
  ] as VerificationRequest[])('asks before routing incomplete or proposed lists %j', (input) => {
    expect(planAnswerVerification(catalog, input)).toMatchObject({ kind: 'ask' });
  });
  it('preserves required checks and snapshots all selected goals', () => {
    const goals = ['latest'];
    const result = planAnswerVerification(
      { ...catalog, setup: { ...catalog.setup, obligations: [checks[1]] } },
      { source: 'user-confirmed', goals },
    );
    goals.length = 0;
    expect(result).toMatchObject({
      kind: 'ready',
      goals: ['latest'],
      source: 'user-confirmed',
      setup: { closed: true, obligations: [checks[1], checks[0]] },
    });
  });
  it('rejects duplicate question mappings, check aliases and a tampered authority tag', () => {
    expect(() =>
      planAnswerVerification(
        { ...catalog, questions: [...catalog.questions!, ...catalog.questions!] },
        request,
      ),
    ).toThrow();
    expect(() =>
      planAnswerVerification(
        {
          ...catalog,
          setup: { ...catalog.setup, obligations: [{ ...checks[0], scope: 'wrong' }] },
        },
        request,
      ),
    ).toThrow();
    expect(() =>
      planAnswerVerification(catalog, {
        source: 'draft',
        goals: ['peak'],
      } as unknown as VerificationRequest),
    ).toThrow();
  });
  it('combines multiple comparisons at one path and preserves shared prerequisites', () => {
    const goals = catalog.goals.map((g) => ({
      ...g,
      checks: [...g.checks, { ...checks[0], id: 'age', kind: 'fresh' }],
    }));
    const result = planAnswerVerification({ ...catalog, goals }, request);
    expect(result.kind === 'ready' && result.setup.obligations.map((o) => o.id)).toEqual([
      'latest',
      'age',
      'peak',
    ]);
  });
  it.each([
    [{ latest: 65, peak: 110 }, 'verified'],
    [{ latest: 65, peak: 65 }, 'withheld'],
    [{ latest: 65 }, 'withheld'],
    [{ latest: 65, peak: 110, extra: 1 }, 'withheld'],
  ] as const)('checks both facts before delivery of %j', async (draft, kind) => {
    const plan = planAnswerVerification(catalog, request);
    if (plan.kind !== 'ready') throw new Error('Expected a complete plan');
    const agent = Agent.create({
      model: 'fixture',
      provider: mock({ reply: JSON.stringify(draft), thinkingMs: 0, chunkDelayMs: 0 }),
    })
      .outputSchema({ parse: (value) => value })
      .answerVerification(plan.setup)
      .build();
    const recorder = recordRun(agent);
    try {
      const final = await answerDelivery(agent, () => agent.run(question), {
        mode: 'strict',
        allowed: () => true,
        authorizeField: (label) => ({ label, unit: ' ms', scoped: true }),
      }).read();
      expect(final.kind).toBe(kind);
      if (kind === 'verified') {
        expect(final).toEqual({ kind: 'verified', text: 'latest 65 ms · peak 110 ms' });
        expect(assessAnswer(recorder.toRecording()).standing).toBe('known');
      }
    } finally {
      recorder.stop();
      await agent.shutdown();
    }
  });
});

it('rejects a changing configuration before reading any accessors', () => {
  let count = 0;
  expect(() =>
    planAnswerVerification(
      {
        ...catalog,
        get setup() {
          count++;
          return catalog.setup;
        },
      },
      request,
    ),
  ).toThrow();
  expect(() =>
    planAnswerVerification(
      {
        ...catalog,
        setup: {
          ...catalog.setup,
          get obligations() {
            count++;
            return [];
          },
        },
      },
      request,
    ),
  ).toThrow();
  expect(count).toBe(0);
});

it('keeps built-in value and freshness checks together for an unchanged sealed setup', async () => {
  const setup = observationVerification({
    task: 'series',
    revision: 'snapshot-1',
    allowed: () => true,
    read: () => undefined,
    fields: [
      {
        key: 'latest',
        subject: 'a',
        unit: 'ms',
        scope: 'now',
        tool: 'lookup',
        freshness: { asOfMs: 10000, maxAgeMs: 5000 },
      },
    ],
  });
  const plan = planAnswerVerification(
    { setup, goals: [{ id: 'latest', checks: [setup.obligations[0]] }] },
    { source: 'app', goals: ['latest'] },
  );
  if (plan.kind !== 'ready') throw new Error('Expected a plan');
  expect(plan.setup.obligations).toBe(setup.obligations);
  expect(() =>
    planAnswerVerification(
      { setup, goals: [{ id: 'peak', checks: [checks[1]] }] },
      { source: 'app', goals: ['peak'] },
    ),
  ).toThrow('cannot be changed');
  expect(plan.setup.obligations.map((o) => o.kind)).toEqual(['observation', 'freshness']);
  const agent = Agent.create({ provider: mock({ reply: '{}' }), model: 'fixture' })
    .outputSchema({ parse: (v) => v })
    .answerVerification(plan.setup)
    .build();
  await agent.shutdown();
});
