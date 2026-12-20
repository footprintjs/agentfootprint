import { testFor } from '../investigation/challenge/test.js';
import { resolveEvidenceNeed } from '../../../lib/context-contract/evidence-navigation.js';
import type { FindingAssessment } from '../policy/index.js';
import type { FindingAction, FindingRead } from '../types.js';
import { permitted, type Attempt, type FindingTurn } from './dispatch.js';
import { selectRecovery } from './selectRecovery.js';

export function propose(turn: FindingTurn, decision: FindingAssessment, previous: Attempt) {
  const { plan } = turn;
  const { scope, recovery } = decision;
  const { request, finder } = previous.read;
  if (!scope || recovery === 'stop' || recovery === 'ask' || !request.scopes.includes(scope))
    return;
  if ((scope !== previous.read.scope) !== (recovery === 'next-scope')) return;
  const resolution = resolveEvidenceNeed(
    { id: recovery, description: decision.reason },
    (plan.recovery ?? []).map((action) => ({
      id: action,
      need: action,
      description: action,
      destination: finder.tool,
      requiredInputs: ['fact', 'scope', 'occurrence'],
    })),
    ['fact', 'scope', 'occurrence'],
  );
  if (resolution.routes?.length !== 1 || resolution.routes[0].status !== 'proposed') return;
  const proposed: FindingRead & { readonly action: FindingAction } = Object.freeze({
    request,
    finder,
    scope,
    action: recovery,
    previous: previous.receipt.occurrence,
    ...(turn.host.investigation ? { challenge: testFor(recovery) } : {}),
  });
  return selectRecovery(
    turn,
    Object.freeze({
      request,
      finder,
      assessment: Object.freeze({ ...decision }),
      receipt: previous.receipt,
    }),
    proposed,
    () =>
      permitted(turn.host, previous) &&
      !turn.signal?.aborted &&
      Date.now() < turn.plan.budget.deadlineMs,
  );
}
