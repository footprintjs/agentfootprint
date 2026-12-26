import { flowChart, FlowChartExecutor, decide } from 'footprintjs';
import { controlDepRecorder } from 'footprintjs/trace';
import {
  chooseFinder,
  type FindingRequest,
  type FinderSelection,
  type FindingAssessment,
} from '../policy/index.js';
import type {
  RecoveryDecision,
  FindingGrant,
  FindingField,
  FindingRead,
  FindingStop,
} from '../types.js';
import { captureFindingProof } from '../replay/capture.js';
import type { FindingTurn, Attempt } from './dispatch.js';
import { propose } from './recover.js';
import { check, verify } from './verify.js';

interface State {
  factId: string;
  revision: string;
  scopes: readonly string[];
  strategy: string;
  version: string;
  selection: string;
  nextScope: string;
  gateNumber: number;
  remainingReads: number;
  allowed: boolean;
  gateReason: string;
  dispatchStop: string;
  dispatchAttempted: boolean;
  didRead: boolean;
  occurrence: string;
  attempts: readonly {
    scope: string;
    occurrence: string;
    outcome: string;
    examined: number | null;
    matches: number | null;
    usable: number | null;
  }[];
  assessmentNumber: number;
  gap: string;
  recovery: string;
  route: RecoveryDecision;
  retry: boolean;
  continuing: boolean;
  finished: boolean;
  verdict: FindingField['status'];
  verifiedReason: string;
  answer: FindingField['status'] | 'withheld';
  [key: string]: unknown;
}

/** The graph carries approved facts. Capabilities and complete receipts remain in the host. */
export async function runFact(turn: FindingTurn, request: FindingRequest) {
  const attempts: Attempt[] = [];
  let selected: FinderSelection;
  let next: FindingRead | undefined;
  let stop: FindingStop | undefined;
  let unconfirmedScope: string | undefined;
  let approved: FindingGrant | undefined;
  let assessment: FindingAssessment;
  let field: FindingField | undefined;
  let decision: RecoveryDecision | undefined;
  function verifyNow(): FindingField {
    const result = verify(turn, request, selected, attempts, stop, unconfirmedScope);
    return decision && (turn.strategies.length || turn.plan.recoveryOverrides?.length)
      ? { ...result, recoveryDecision: decision }
      : result;
  }
  const chart = flowChart<State>(
    'Bind requested fact',
    (s) => {
      s.factId = request.id;
      s.revision = request.revision;
      s.scopes = [...request.scopes];
      s.attempts = [];
      s.continuing = false;
    },
    'bind',
  )
    .addFunction(
      'Select exact finder',
      (s) => {
        selected = chooseFinder(
          { ...request, id: s.factId, revision: s.revision, scopes: [...s.scopes] },
          turn.plan.finders,
        );
        s.selection = selected.reason;
        if (selected.kind === 'selected') {
          const finder = selected.finder;
          s.strategy = finder.id;
          s.version = finder.version;
          s.nextScope = s.scopes[0];
          next = Object.freeze({ request, finder, scope: s.scopes[0], action: 'initial' });
        } else {
          s.strategy = '';
          s.version = '';
          s.nextScope = '';
        }
      },
      'plan',
    )
    .addFunction(
      'Authorize read and check shared budget',
      (s) => {
        s.gateNumber = s.continuing ? 2 : 1;
        s.remainingReads = turn.plan.budget.reads - turn.spent.reads;
        const gate =
          s.factId === request.id && s.strategy && next && s.nextScope === next.scope
            ? turn.guard(next, attempts.at(-1))
            : 'denied';
        approved = typeof gate === 'string' ? undefined : gate;
        s.allowed = !!approved;
        if (typeof gate === 'string') stop = gate;
        s.gateReason = stop ?? 'authorized';
      },
      'gate',
    )
    .addDeciderFunction(
      'May this read run?',
      (s) =>
        decide(
          s,
          [
            {
              when: { allowed: { eq: true }, gateNumber: { lte: 2 }, remainingReads: { gt: 0 } },
              then: 'read',
              label: 'Approved read with budget',
            },
          ],
          { branch: 'skip', label: 'No eligible read' },
        ),
      'dispatch',
    )
    .addFunctionBranch('read', 'Read authorized scope', async (s) => {
      if (
        !approved ||
        !next ||
        !s.allowed ||
        next.scope !== s.nextScope ||
        next.request.id !== s.factId ||
        next.request.revision !== s.revision ||
        !s.strategy
      )
        throw new Error('Unbound finding dispatch');
      const actual = await turn.execute(next, approved, attempts.at(-1));
      if ('stop' in actual) {
        stop = actual.stop;
        if (actual.dispatchAttempted) unconfirmedScope = next.scope;
        s.dispatchStop = actual.stop;
        s.dispatchAttempted = actual.dispatchAttempted;
        s.didRead = false;
        return;
      }
      attempts.push(actual);
      const { scope, occurrence, outcome, examined, matches, usable } = actual.receipt;
      s.occurrence = occurrence;
      s.attempts = [
        ...s.attempts,
        {
          scope,
          occurrence,
          outcome,
          examined: examined ?? null,
          matches: matches ?? null,
          usable: usable ?? null,
        },
      ];
      s.didRead = true;
    })
    .addFunctionBranch('skip', 'Do not dispatch', (s) => {
      s.didRead = false;
    })
    .setDefault('skip')
    .end()
    .addFunction(
      'Assess identity, coverage and inputs',
      (s) => {
        if (
          s.attempts.length !== attempts.length ||
          (s.didRead && s.occurrence !== attempts.at(-1)?.receipt.occurrence)
        )
          throw new Error('Unbound finding occurrence');
        s.assessmentNumber = s.gateNumber;
        assessment = check(request, attempts, Date.now());
        s.gap = s.didRead ? assessment.reason : stop ?? s.gateReason;
      },
      'assess',
    )
    .addFunction(
      'Select authorized recovery',
      (s) => {
        const prior = attempts.at(-1);
        const choice =
          prior &&
          s.assessmentNumber === 1 &&
          s.gap === assessment.reason &&
          s.attempts.length === 1 &&
          s.scopes.includes(prior.read.scope)
            ? propose(turn, assessment, prior)
            : undefined;
        next = choice?.next;
        if (choice) {
          decision = Object.freeze(choice.decision);
          s.route = decision;
        }
        s.recovery = choice?.decision.recovery ?? (assessment.recovery === 'ask' ? 'ask' : 'stop');
        if (next) s.nextScope = next.scope;
        s.retry = !!next;
      },
      'recover',
    )
    .addDeciderFunction(
      'Check another scope or repair the read?',
      (s) =>
        decide(
          s,
          [
            {
              when: { retry: { eq: true }, assessmentNumber: { eq: 1 } },
              then: 'again',
              label: 'One registered recovery',
            },
          ],
          { branch: 'finish', label: 'No further reads' },
        ),
      'continue',
    )
    .addFunctionBranch('again', 'Return to authorization', (s) => {
      s.continuing = true;
    })
    .loopTo('gate')
    .addFunctionBranch('finish', 'Close the search', (s) => {
      s.finished = true;
    })
    .setDefault('finish')
    .end()
    .addFunction(
      'Verify finding against the request',
      (s) => {
        if (
          !s.finished ||
          s.factId !== request.id ||
          s.attempts.length !== attempts.length ||
          !s.gap ||
          (s.allowed && !attempts.length && !stop)
        )
          throw new Error('Incomplete search');
        field = verifyNow();
        s.verdict = field.status;
        s.verifiedReason = field.reason;
      },
      'verify',
    )
    .addFunction(
      'Select permitted finding',
      (s) => {
        if (!field || field.reason !== s.verifiedReason) throw new Error('Missing verification');
        s.answer =
          turn.plan.delivery === 'strict' && (s.verdict === 'unknown' || s.verdict === 'partial')
            ? 'withheld'
            : s.verdict;
      },
      'deliver',
    )
    .build();

  const executor = new FlowChartExecutor(chart);
  const control = controlDepRecorder({ captureCoverage: true });
  executor.setReadTracking('full');
  executor.enableNarrative();
  executor.attachCombinedRecorder(control);
  await executor.run();
  const snapshot = executor.getSnapshot();
  if (!field || !snapshot.sharedState.answer) throw new Error('Incomplete finding');
  const proof = captureFindingProof({ snapshot, control: control.toSnapshot() });
  return { field, proof, attempts, recheck: verifyNow };
}
