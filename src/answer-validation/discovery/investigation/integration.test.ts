import { describe, expect, it } from 'vitest';
import { findEvidence, type FindingReview, type InvestigationBasis } from '../../../index.js';
import {
  setup,
  plugin,
  pin,
} from '../../../../test/answer-validation/discovery/strategies.fixture.js';

import {
  absent,
  request,
  finder,
} from '../../../../test/answer-validation/discovery/policy/fixture.js';

function example() {
  const { plan, host, calls } = setup([]);
  const fact = plan.requests[0];
  const basis: InvestigationBasis = {
    factId: fact.id,
    revision: fact.revision,
    call: 'decision-1',
    sources: [
      { id: 'g', role: 'goal', kind: 'user', occurrence: 'question', active: true, supplied: true },
      {
        id: 't',
        role: 'target',
        kind: 'history',
        occurrence: 'selection',
        active: true,
        supplied: true,
      },
      {
        id: 'c',
        role: 'coverage',
        kind: 'policy',
        occurrence: 'scope',
        active: true,
        supplied: true,
      },
      {
        id: 'r',
        role: 'order',
        kind: 'policy',
        occurrence: 'routing',
        active: true,
        supplied: true,
      },
    ],
    proposal: { call: 'decision-1', citations: { goal: 'g', target: 't', coverage: 'c' } },
  };
  let active = true;
  const reviews: FindingReview[] = [];
  const run = () =>
    findEvidence(plan, {
      ...host,
      investigation: {
        bind: () => basis,
        current: () => active,
        retain: (r) => reviews.push(r),
      },
    });
  return {
    plan,
    host,
    basis,
    run,
    calls,
    reviews,
    revoke: () => {
      active = false;
    },
  };
}

describe('context-linked investigation', () => {
  it('binds a distinguishing next-scope test, repairs only the disputed draft and preserves reads', async () => {
    const { run, calls, reviews } = example();
    const report = await run();
    expect(calls).toHaveLength(2);
    expect(calls[1].challenge).toEqual({ hypothesis: 'scope-gap', predicts: 'another-match' });
    const [review] = reviews;
    expect(review.pin).toEqual(report.proofs[0].pin);
    const { factId, runId, revision } = review.pin;
    const draft = { factId, runId, revision, candidate: 'd1', claim: 'absent' as const };
    const result = await review.check(draft);
    expect(result).toMatchObject({
      route: 'revise',
      note: 'match-recorded',
      investigation: {
        version: 1,
        context: 'active',
        hypothesis: 'scope-gap',
        evidence: 'match',
        correction: 'updated',
      },
    });
    expect(JSON.stringify(result)).not.toMatch(/question|selection|private-result/);
    expect((await review.check({ ...draft, candidate: 'd2', claim: 'present' })).route).toBe(
      'supported',
    );
    expect((await review.check({ ...draft, candidate: 'd3' })).route).toBe('withheld');
    expect(calls).toHaveLength(2);
  });
  it('cannot substitute order for coverage, change call, or guess a target', async () => {
    for (const update of ['order', 'call', 'inactive', 'assumption', 'unseen', 'duplicate']) {
      const { basis, calls, run } = example();
      if (update === 'order') Object.assign(basis.proposal?.citations ?? {}, { coverage: 'r' });
      if (update === 'call') Object.assign(basis.proposal ?? {}, { call: 'other' });
      if (update === 'inactive') Object.assign(basis.sources[1], { active: false });
      if (update === 'assumption') Object.assign(basis.sources[1], { kind: 'assumption' });
      if (update === 'unseen') Object.assign(basis.sources[1], { supplied: false });
      if (update === 'duplicate') Object.assign(basis.sources[2], { id: 't' });
      expect((await run()).delivery).not.toBe('verified');
      expect(calls).toHaveLength(0);
    }
  });
  it('will not disclose a stale result or allow concurrent rewrites', async () => {
    const { run, calls, reviews, revoke } = example();
    await run();
    const review = reviews[0];
    const { factId, runId, revision } = review.pin;
    const draft = { factId, runId, revision, candidate: 'd1', claim: 'absent' as const };
    const first = review.check(draft);
    const second = review.check(draft);
    revoke();
    expect(await first).toEqual({ route: 'withheld' });
    expect(await second).toEqual({ route: 'withheld' });
    expect(calls).toHaveLength(2);
  });
});

function draftFor(review: FindingReview) {
  const { factId, runId, revision } = review.pin;
  return { factId, runId, revision, candidate: 'original', claim: 'absent' as const };
}

describe('review authority', () => {
  it('does not grant a new search from a proposal or a recovery override', async () => {
    const { basis, reviews } = example();
    const { plan, host, calls } = setup([plugin], { recoveryOverrides: [pin] });
    const report = await findEvidence(plan, {
      ...host,
      investigation: { bind: () => basis, current: () => true, retain: (r) => reviews.push(r) },
    });
    expect(report.fields[0]?.recoveryDecision?.strategyMode).toBe('override');
    expect(calls.map((x) => x.scope)).toEqual(['east', 'north']);
    const [review] = reviews;
    const draft = draftFor(review);
    expect(Object.isFrozen(review.basis.sources[0])).toBe(true);
    Object.assign(basis.sources[0], { active: false });
    expect(review.basis.sources[0].active).toBe(true);
    expect((await review.check({ ...draft, runId: 'cross-run' })).route).toBe('withheld');
    expect((await review.check({ ...draft, revision: 'changed' })).route).toBe('withheld');
    expect((await review.check({ ...draft, factId: 'different' })).route).toBe('withheld');
    expect((await review.check(draft)).route).toBe('revise');
    expect((await review.check({ ...draft, candidate: 'incorrect' })).route).toBe('withheld');
    expect((await review.check({ ...draft, candidate: 'third', claim: 'present' })).route).toBe(
      'withheld',
    );
    expect(calls).toHaveLength(2);
  });
  it('does not turn unchecked scope into absence when the read budget runs out', async () => {
    const { plan, host, basis, reviews, calls } = example();
    const limited = { ...plan, budget: { ...plan.budget, reads: 1 } };
    const run = (strict: boolean) =>
      findEvidence(
        { ...limited, delivery: strict ? 'strict' : 'review' },
        {
          ...host,
          investigation: { bind: () => basis, current: () => true, retain: (r) => reviews.push(r) },
        },
      );
    expect((await run(true)).delivery).toBe('withheld');
    expect(reviews).toHaveLength(0);
    expect((await run(false)).delivery).toBe('review');
    const [review] = reviews;
    const draft = draftFor(review);
    expect(await review.check(draft)).toMatchObject({
      route: 'revise',
      note: 'incomplete-coverage',
    });
    expect(await review.check({ ...draft, candidate: 'second', claim: 'unknown' })).toMatchObject({
      route: 'unresolved',
    });
    expect(calls).toHaveLength(2);
  });
  it('retains a complete typed negative only within its own scope', async () => {
    const { basis, reviews } = example();
    const { host, plan } = setup([], {
      requests: [{ ...request, maxAgeMs: 60000 }],
      finders: [finder],
    });
    const result = await findEvidence(plan, {
      ...host,
      dispatch: async (_attempt, { inputId }) => ({
        resultId: absent.occurrence,
        inputId,
        receipt: { ...absent, observedAt: Date.now() },
      }),
      investigation: { bind: () => basis, current: () => true, retain: (r) => reviews.push(r) },
    });
    expect(result.fields[0]?.status).toBe('absent-in-scope');
    expect(await reviews[0].check(draftFor(reviews[0]))).toMatchObject({
      route: 'supported',
      investigation: { evidence: 'scoped-absence' },
    });
  });
  it('checks every fact before any reads and withholds on a broken policy', async () => {
    const { plan, host, basis, calls } = example();
    for (const policy of [
      { bind: () => basis, current: () => true },
      { bind: () => ({ ...basis, proposal: null }), current: () => true },
      { bind: () => basis, current: () => Promise.resolve(true) },
      {
        bind: () => basis,
        current: () => {
          throw new Error('stale');
        },
      },
    ]) {
      const result = await findEvidence(
        { ...plan, requests: [plan.requests[0], { ...plan.requests[0], id: 'unbound' }] },
        {
          ...host,
          investigation: policy as typeof host.investigation,
        },
      );
      expect(result.delivery).toBe('withheld');
      expect(calls).toHaveLength(0);
    }
  });
  it('keeps the review sealed if the host withdraws during retention', async () => {
    const { plan, host, basis, reviews } = example();
    let active = true;
    const report = await findEvidence(plan, {
      ...host,
      investigation: {
        bind: () => basis,
        current: () => active,
        retain: (r) => {
          reviews.push(r);
          active = false;
        },
      },
    });
    expect(report.delivery).toBe('withheld');
    active = true;
    expect(await reviews[0].check(draftFor(reviews[0]))).toEqual({ route: 'withheld' });
  });
});

it('binds context and policy before a reused host can change turns', async () => {
  const { plan, host, calls, basis } = example();
  const reusable = { ...host, investigation: { bind: () => basis, current: () => false } };
  const pending = findEvidence(plan, reusable);
  Reflect.deleteProperty(reusable, 'investigation');
  expect((await pending).delivery).toBe('withheld');
  expect(calls).toHaveLength(0);
  const retained: FindingReview[] = [];
  const review = findEvidence(plan, {
    ...host,
    investigation: { bind: () => basis, current: () => true, retain: (r) => retained.push(r) },
  });
  Object.assign(basis.sources[1], { occurrence: 'later-selection' });
  await review;
  expect(retained[0].basis.sources[1].occurrence).toBe('selection');
});
