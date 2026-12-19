import { ownData } from '../../../lib/boundedJson.js';
import { isPlaceholder } from '../../../redaction/marker.js';
import { servedFields } from '../fields/served.js';
import { fieldSource } from '../fields/source.js';
import type { VerificationSetup } from '../types.js';
import type { ServedFactVerificationOptions } from './types.js';

/**
 * Compare a numeric column on one identified describedResult facts row with
 * the accepted provider message and answer. The complete model projection
 * must survive intact. Keep the entity in the answer for the independent
 * argument, original return and answer checks. With .claims(), declare the
 * same entity and field and add an enforcing base with agentChecks ['claims']
 * and requestedFacts. The value check is field:served-measurement@1.
 * The authorizer never supplies a substitute value.
 */
export function servedFactVerification<T = unknown>(
  options: ServedFactVerificationOptions,
): VerificationSetup<T> {
  const plan = ownData(options, [
    'task',
    'revision',
    'tool',
    'field',
    'entity',
    'argument',
    'allowed',
    'read',
  ]) as unknown as ServedFactVerificationOptions;
  const { field, entity, argument, task, revision, allowed, read } = plan;
  if (
    [plan.tool, field, entity, argument, revision].some(isPlaceholder) ||
    typeof field !== 'string' ||
    !/^[A-Za-z][A-Za-z0-9_-]{0,47}$/u.test(field) ||
    ['entity', 'agent', 'verification'].includes(field) ||
    typeof entity !== 'string' ||
    !entity.trim() ||
    entity.length > 256
  )
    throw new Error('Invalid served fact selection.');
  const authority = { revision, allowed, read, source: { mode: 'tool' as const, name: plan.tool } };
  const { source } = fieldSource(authority);
  return servedFields<T>(
    {
      ...authority,
      allowed: (id) => !isPlaceholder(id) && allowed(id),
      task,
      target: { field: 'entity', value: entity, argument },
    },
    source,
    new Map([
      ['entity', 'text'],
      [field, 'measurement'],
    ]),
    (key, value) =>
      key === 'entity'
        ? typeof value === 'string' && !!value.trim()
        : key === field && typeof value === 'number' && Number.isFinite(value),
    Object.freeze({ field, entity }),
  );
}
