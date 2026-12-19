import { resolveEvidenceNeed } from '../../../lib/context-contract/evidence-navigation.js';
import type { FindingAssessment } from '../policy/index.js';
import type { FindingPlan, FindingRead } from '../types.js';
import type { Attempt } from './dispatch.js';

export function propose(
  plan: FindingPlan,
  decision: FindingAssessment,
  previous: Attempt,
): FindingRead | undefined {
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
  return Object.freeze({
    request,
    finder,
    scope,
    action: recovery,
    previous: previous.receipt.occurrence,
  });
}
