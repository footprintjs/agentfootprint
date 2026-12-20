import { afterEach, expect, it, vi } from 'vitest';
import { findEvidence, type FindingReview } from '../../../index.js';
import { setup } from '../../../../test/answer-validation/discovery/strategies.fixture.js';

async function start(
  options: { failure?: boolean; partial?: boolean; canUse?: () => boolean } = {},
) {
  const { plan, host, calls } = setup([]);
  let active = true;
  const controller = new AbortController();
  const reviews: FindingReview[] = [];
  await findEvidence(
    { ...plan, budget: { ...plan.budget, reads: options.partial ? 1 : 5 } },
    {
      ...host,
      canUse: options.canUse ?? host.canUse,
      ...(options.failure
        ? {
            dispatch: async () => {
              throw new Error('private exception');
            },
          }
        : {}),
      investigation: {
        bind: ({ id, revision }) => ({
          factId: id,
          revision,
          call: 'internal',
          sources: (['target', 'goal', 'coverage'] as const).map((role) => ({
            id: role,
            role,
            kind: 'user',
            active: true,
            supplied: true,
            occurrence: 'private',
          })),
        }),
        current: () => active,
        retain: (r) => reviews.push(r),
      },
    },
    controller.signal,
  );
  const [review] = reviews;
  const { factId, revision, runId } = review.pin;
  const draft = { factId, revision, runId, candidate: 'secret-001', claim: 'absent' as const };
  const inspect = review.checkWithRecord!;
  return {
    draft,
    inspect,
    review,
    calls,
    deadline: plan.budget.deadlineMs,
    cancel: () => controller.abort(),
    revoke: () => {
      active = false;
    },
  };
}
afterEach(() => vi.restoreAllMocks());

it('separates host reasons from replay and links both real chart branches without a new lookup', async () => {
  const { draft, inspect, calls } = await start();
  const first = await inspect(draft);
  expect(first.decision.route).toBe('revise');
  const second = await inspect({ ...draft, candidate: 'secret-002' });
  expect(second.decision).toEqual({ route: 'withheld' });
  expect(second.reason).toBe('replacement-exhausted');
  expect(second.replay).toEqual({
    version: 1,
    attempts: [
      { claim: 'absent', evidence: 'match', branch: 'repair', route: 'revise' },
      { claim: 'absent', evidence: 'match', branch: 'block', route: 'withheld' },
    ],
  });
  expect(first.replay.attempts).toHaveLength(1);
  expect(Object.isFrozen(second.replay.attempts[0])).toBe(true);
  expect(JSON.stringify(second.replay)).not.toMatch(
    /private|secret|internal|exhausted|factId|runId|sha256/,
  );
  expect((await inspect(draft)).reason).toBe('closed');
  expect(calls).toHaveLength(2);
});
it('rejects bad input, overlap and reuse separately and shares the existing retry latch', async () => {
  const { draft, inspect, review } = await start();
  expect((await inspect({ ...draft, runId: 'other' })).reason).toBe('invalid-draft');
  expect((await inspect({ ...draft, extra: 'invalid' } as typeof draft)).reason).toBe(
    'invalid-draft',
  );
  const pending = review.check(draft);
  expect((await inspect(draft)).reason).toBe('busy');
  expect((await pending).route).toBe('revise');
  expect((await inspect(draft)).reason).toBe('repeated-draft');
  const final = await inspect({ ...draft, candidate: 'fresh', claim: 'present' });
  expect(final.replay.attempts.map((x) => x.branch)).toEqual(['repair', 'accept']);
  expect(await review.check(draft)).toEqual({ route: 'withheld' });
});
it.each([-1, 0, 1])(
  'checks the absolute deadline at offset %i without reviving expired reviews',
  async (offset) => {
    const { draft, inspect, deadline, calls } = await start();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(deadline + offset);
    const res = await inspect({ ...draft, claim: 'present' });
    if (offset < 0) expect(res.decision.route).toBe('supported');
    else {
      expect(res).toEqual({
        decision: { route: 'withheld' },
        reason: 'deadline',
        replay: { version: 1, attempts: [], stopped: 'before-review' },
      });
      clock.mockReturnValue(deadline - 100);
      expect((await inspect(draft)).reason).toBe('deadline');
    }
    expect(calls).toHaveLength(2);
  },
);
it.each(['deadline', 'access-revoked', 'cancelled'] as const)(
  'rechecks %s after a successful lookup and during proof access',
  async (reason) => {
    const { draft, inspect, deadline, calls, cancel, revoke } = await start();
    const pending = inspect(draft);
    if (reason === 'deadline') vi.spyOn(Date, 'now').mockReturnValue(deadline);
    if (reason === 'cancelled') cancel();
    if (reason === 'access-revoked') revoke();
    const denied = await pending;
    expect(denied.reason).toBe(reason);
    expect(denied.replay.attempts).toEqual([]);
    expect(denied.decision).toEqual({ route: 'withheld' });
    expect(calls).toHaveLength(2);
  },
);
it('never discloses a stale first attempt after revocation or expiry before the replacement', async () => {
  for (const expiry of [true, false]) {
    const { draft, inspect, deadline, revoke } = await start();
    expect((await inspect(draft)).decision.route).toBe('revise');
    if (expiry) vi.spyOn(Date, 'now').mockReturnValue(deadline);
    else revoke();
    const next = await inspect({ ...draft, claim: 'present', candidate: 'second' });
    expect(next.reason).toBe(expiry ? 'deadline' : 'access-revoked');
    expect(next.replay.attempts).toEqual([]);
    vi.restoreAllMocks();
  }
});
it.each(['unavailable', 'incomplete-coverage'] as const)(
  'reports %s distinctly and never turns it into absence',
  async (note) => {
    const { draft, inspect } = await start({
      failure: note === 'unavailable',
      partial: note === 'incomplete-coverage',
    });
    expect((await inspect(draft)).decision).toMatchObject({ route: 'revise', note });
    const gap = await inspect({ ...draft, claim: 'unknown', candidate: 'new' });
    expect(gap.replay.attempts.map((a) => a.branch)).toEqual(['repair', 'gap']);
    expect(gap.decision.route).toBe('unresolved');
  },
);

it.each(['access-revoked', 'review-failed'] as const)(
  'permanently retires a proof on a failed occurrence check (%s)',
  async (reason) => {
    let permit = true;
    const { draft, inspect, calls } = await start({
      canUse: () => {
        if (!permit && reason === 'review-failed') throw new Error('private');
        return permit;
      },
    });
    expect((await inspect(draft)).decision.route).toBe('revise');
    const next = { ...draft, candidate: 'second', claim: 'present' as const };
    for (permit of [false, true]) {
      const result = await inspect(next);
      expect(result.reason).toBe(reason);
      expect(result.replay.attempts).toEqual([]);
      expect(result.decision).toEqual({ route: 'withheld' });
    }
    expect(calls).toHaveLength(2);
  },
);

it('keeps the original note vocabulary and omits misleading coverage guidance', async () => {
  const { review, draft } = await start({ failure: true });
  const reply = await review.check(draft);
  expect(reply.route).toBe('revise');
  expect(reply.investigation?.evidence).toBe('unavailable');
  expect(reply).not.toHaveProperty('note');
  expect(JSON.stringify(reply)).not.toMatch(/reason|private|replay|incomplete-coverage/);
});

it('keeps the old serialized order when a revision has an established note', async () => {
  const { review, draft } = await start();
  const decision = await review.check(draft);
  expect(Object.keys(decision)).toEqual(['route', 'investigation', 'note', 'revisit']);
  expect(decision.note).toBe('match-recorded');
  expect(JSON.stringify(decision)).not.toMatch(/reason|private|replay|branch/);
});
