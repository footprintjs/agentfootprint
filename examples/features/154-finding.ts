/** Run with npm run example examples/features/154-finding.ts. */
import {
  assessActionAcknowledgment,
  bindActionClaim,
  findEvidence,
  readFindingProof,
  type FindingReview,
  type FindingInvestigation,
  type RecoveryStrategy,
  type RecoveryOverride,
} from '../../src/index.js';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'features/154-finding',
  title: 'Check another authorized source',
  group: 'features',
  description: 'Follow one missing result to a second source and reopen the saved decision.',
  defaultInput: 'Did either meter record a reading?',
  providerSlots: [],
  tags: ['features', 'evidence'],
};

// #region search
async function search(
  recoveryStrategies: readonly RecoveryStrategy[] = [],
  recoveryOverrides: readonly RecoveryOverride[] = [],
  investigation?: FindingInvestigation,
) {
  const contract = {
    task: 'meter',
    version: '1',
    metric: 'water',
    intent: 'existence',
    revision: 'snapshot',
    unit: 'L',
    predicate: 'any',
    scopes: ['west', 'east'],
  } as const;
  const request = {
    ...contract,
    id: 'reading',
    subject: 'garden',
    origin: 'app',
    window: { start: 0, end: 60000 },
  } as const;
  const finder = { ...contract, id: 'water', tool: 'read_meter', priority: 1 };
  const permitted = new Set(['west', 'east']);
  // These two synthetic results stand in for the host's tool runner.
  const sources = new Map([
    ['west', { id: 'west-result', count: 0 }],
    ['east', { id: 'east-result', count: 4 }],
  ]);
  return findEvidence(
    {
      requests: [request],
      finders: [finder],
      budget: { reads: 2, cost: 2, deadlineMs: Date.now() + 5000 },
      recovery: ['next-scope'],
      recoveryOverrides,
    },
    {
      investigation,
      recoveryStrategies,
      authorize: ({ scope }) =>
        permitted.has(scope)
          ? { effects: 'read', revision: 'snapshot', cost: 1, inputId: scope }
          : undefined,
      canUse: ({ scope }, id) => permitted.has(scope) && sources.get(scope)?.id === id,
      async dispatch({ scope }) {
        const result = sources.get(scope);
        if (!result) throw new Error('Missing meter');
        const { id, count } = result;
        return {
          resultId: id,
          inputId: scope,
          receipt: {
            requestId: 'reading',
            scope,
            subject: 'garden',
            revision: 'snapshot',
            metric: 'water',
            unit: 'L',
            predicate: 'any',
            window: { start: 0, end: 60000 },
            tool: 'read_meter',
            occurrence: id,
            authorized: true,
            identity: 'bound',
            outcome: 'returned',
            examined: count,
            matches: count,
            usable: count,
            complete: true,
            gaps: false,
            conflict: false,
          },
        };
      },
    },
  );
}
// #endregion search

// #region review
export async function reviewMeter() {
  const reviews: FindingReview[] = [];
  await search([], [], {
    bind: ({ id, revision }) => ({
      factId: id,
      revision,
      call: 'meter-request',
      sources: (['goal', 'target', 'coverage'] as const).map((role) => ({
        id: role,
        role,
        occurrence: 'request',
        kind: 'user',
        active: true,
        supplied: true,
      })),
    }),
    // Synthetic example. Recheck real access to this revision at every use.
    current: (basis) => basis.revision === 'snapshot',
    retain: (review) => reviews.push(review),
  });
  const [review] = reviews;
  if (!review?.checkWithRecord) return;
  const { factId, revision, runId } = review.pin;
  const link = { factId, revision, runId };
  const first = await review.checkWithRecord({ ...link, candidate: 'a', claim: 'absent' });
  if (first.decision.route !== 'revise') return first;
  // This scripted replacement uses the same search.
  return review.checkWithRecord({ ...link, candidate: 'b', claim: 'present' });
}
// #endregion review

// #region strategies
export async function comparePolicies() {
  const policies: readonly RecoveryStrategy[] = [
    {
      id: 'check-both',
      version: '1',
      priority: 20,
      matches: ({ assessment }) => assessment.recovery === 'next-scope',
      choose: () => 'default',
    },
    {
      id: 'first-only',
      version: '1',
      priority: 10,
      matches: ({ assessment }) => assessment.recovery === 'next-scope',
      choose: () => 'stop',
    },
  ];
  const automatic = await search(policies);
  const pinned = await search(policies, [
    { factId: 'reading', strategy: 'first-only', version: '1' },
  ]);
  return { automatic, pinned };
}
// #endregion strategies

// #region correction
function correction() {
  const link = { runId: 'earlier', messageId: 'message' };
  const history = {
    prior: { ...link, author: 'model', delivery: 'displayed' },
    challenged: true,
    claim: { ...link, tool: 'meter', displayName: 'meter', calls: 3, timeouts: 3 },
    record: { runId: link.runId, completed: true, toolCalls: { complete: true, calls: [] } },
  } as const;
  const binding = bindActionClaim(history, 'meter-claim', 'follow-up', false, {
    singleClaim: true,
  });
  if (!binding) return;
  return assessActionAcknowledgment(
    {
      history,
      binding,
      receipt: {
        ...link,
        author: 'model',
        feedback: false,
        claimId: 'meter-claim',
        responseId: 'follow-up',
        response: {
          answer: 'I made that up.',
          correction: {
            claimId: 'meter-claim',
            action: 'retract',
            correctedFacts: { calls: 0, timeouts: 0 },
          },
        },
      },
    },
    true,
  );
}
// #endregion correction

export async function run(_input: string): Promise<string> {
  const reply = correction();
  const result = await search();
  if (result.delivery !== 'verified' || reply?.state !== 'recorded') return 'Unable to verify.';
  const saved = result.proofs[0];
  if (!saved) return 'Replay unavailable.';
  const step = await readFindingProof({
    pin: saved.pin,
    read: () => saved.record,
    // Synthetic data only. A real host rechecks the caller's current permissions.
    authorize: (ref) =>
      ref.runId === saved.pin.runId &&
      ref.revision === 'snapshot' &&
      (!ref.scope || ['west', 'east'].includes(ref.scope)) &&
      (!ref.occurrence || ref.occurrence === ref.scope + '-result'),
  });
  return JSON.stringify({
    finding: result.fields[0],
    reopened: step.status,
    withdrawal: reply.fields[0]?.finding,
  });
}
if (isCliEntry(import.meta.url)) {
  run(meta.defaultInput ?? '').then(printResult, (error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
