import { copyJson, ownData } from '../../lib/boundedJson.js';
import { sha256Hex } from '../../lib/sha256.js';
import { stableJson } from '../../lib/stableJson.js';
import type { DeclaredClaim } from '../../integrity/unsupported-claim/check.js';
import type { ResolvedAnswerValidation } from '../types.js';
import { observationsOf, projectionOf } from '../verification/fields/enrollment.js';
import type { RequestedFacts } from './types.js';

const token = (v: unknown): v is string =>
  typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_./:@-]{0,127}$/u.test(v);
function requirePlan(condition: unknown): asserts condition {
  if (!condition) throw new Error('Invalid or ambiguous answerValidation.requestedFacts plan.');
}

/** Detach before any run. Never fill a hole from a draft or a tool. */
export function readRequestedFacts(
  value: unknown,
  config: Pick<ResolvedAnswerValidation, 'agentChecks' | 'mode'>,
) {
  if (value === undefined) return undefined;
  const plan = copyJson(value, 16384, true, 6) as RequestedFacts;
  const { requestId, source, items, onGap } = ownData(plan, [
    'requestId',
    'source',
    'items',
    'onGap',
  ]);
  requirePlan(config.agentChecks.includes('claims') && token(requestId));
  requirePlan(source === 'app' || source === 'user-confirmed' || source === 'model-proposed');
  requirePlan(
    onGap === undefined || onGap === 'label' || (onGap === 'withhold' && config.mode === 'enforce'),
  );
  requirePlan(Array.isArray(items) && items.length > 0 && items.length <= 32);
  const names = new Set<string>();
  const ids = new Set<string>();
  for (const item of items) {
    const { field, checkId, origin, tool, time } = ownData(item, [
      'field',
      'origin',
      'checkId',
      'tool',
      'time',
    ]);
    requirePlan(
      typeof field === 'string' &&
        /^[A-Za-z][A-Za-z0-9_-]{0,47}$/u.test(field) &&
        !names.has(field),
    );
    requirePlan(origin === 'app' || origin === 'user' || origin === 'model');
    requirePlan(tool === undefined || token(tool));
    requirePlan(token(checkId) && !checkId.startsWith('agent:') && !ids.has(checkId));
    names.add(field);
    ids.add(checkId);
    if (time !== undefined) {
      const { scope, checkId: period } = ownData(time, ['scope', 'checkId']);
      requirePlan(
        token(scope) && token(period) && !period.startsWith('agent:') && !ids.has(period),
      );
      ids.add(period);
    }
  }
  return plan;
}

/** Same-request continuation needs the same policy, list, subjects and time
 * scopes. Only the digest crosses the checkpoint. A host still owns custody. */
export function requestedFactsPin(
  config: ResolvedAnswerValidation,
  claims: readonly DeclaredClaim[],
  verification?: string,
) {
  const plan = config.requestedFacts;
  requirePlan(plan);
  const projection = projectionOf(config.validate);
  const fact = projection?.fact;
  if (fact) {
    const claim = claims.find((c) => c.answerField === fact.field);
    requirePlan(
      claim?.entity === fact.entity &&
        claim.field === fact.field &&
        plan.items.some(
          (item) =>
            item.field === fact.field &&
            item.checkId === fact.field + ':served-measurement@1' &&
            item.tool === projection.name,
        ),
    );
  }
  const observations = observationsOf(config.validate);
  const subjects = plan.items.map((item) => {
    const claim = claims.find((c) => c.answerField === item.field);
    requirePlan(
      claim &&
        typeof claim.entity === 'string' &&
        claim.entity.length > 0 &&
        claim.entity.length <= 256 &&
        typeof claim.field === 'string' &&
        claim.field.length > 0 &&
        claim.field.length <= 256,
    );
    // A time pass can never stand in for the corresponding measurement.
    const observation = observations?.find((row) => row.key === item.field);
    if (observation) {
      requirePlan(
        observation.subject === claim.entity &&
          observation.key === claim.field &&
          item.checkId === observation.key + ':observation@1' &&
          item.tool === (observation.historicalOccurrence ? undefined : observation.tool) &&
          (!item.time || item.time.scope === observation.scope) &&
          (!observation.freshness ||
            item.time?.checkId === 'age.' + observation.key + ':freshness@1'),
      );
    }
    return [claim.entity, claim.field];
  });
  const encoded = stableJson({
    requestedFacts: plan,
    subjects,
    verification: verification ?? null,
    validator: [
      config.id,
      config.version,
      config.mode,
      config.limits,
      config.requiredPaths ?? [],
      config.agentChecks,
    ],
  });
  requirePlan(encoded);
  return sha256Hex(encoded);
}
