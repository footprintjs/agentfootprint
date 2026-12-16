import type { ArmFacets, ArmMemoryFacet } from './types.js';

const text = (value: string) => value.trim().length > 0;
type Checks<T> = Record<keyof T, (value: string) => boolean>;
const posture = (value: string) => ['assist', 'guard', 'rails'].includes(value);
const fields: Checks<Omit<ArmFacets, 'memory'>> = {
  model: text,
  provider: text,
  window: text,
  scorer: text,
  reactMode: (value) =>
    ['classic', 'dynamic', 'dynamic-grouped', 'dynamic-whole-pass'].includes(value),
  evidenceGate: posture,
  routing: posture,
  continuity: (value) => value === 'turn' || value === 'conversation',
};
const memoryFields: Checks<ArmMemoryFacet> = {
  id: text,
  type: text,
  strategy: text,
  retrieval: text,
  embedderId: text,
  flavor: text,
};

/** Count only declarations the manifest reader understands. Reject typos before any runner call. */
export function declaredFacetCount(facets: ArmFacets | undefined): number {
  if (facets === undefined) return 0;
  return count(facets, fields, '');
}

function count(
  record: object,
  checks: Record<string, (value: string) => boolean>,
  path: string,
): number {
  if (
    !record ||
    typeof record !== 'object' ||
    Array.isArray(record) ||
    (Object.getPrototypeOf(record) !== Object.prototype && Object.getPrototypeOf(record) !== null)
  ) {
    throw new TypeError('compareStrategyArms: expected a plain facet declaration.');
  }
  let total = 0;
  for (const key of Reflect.ownKeys(record)) {
    const field = Object.getOwnPropertyDescriptor(record, key);
    if (typeof key !== 'string' || !field?.enumerable || !('value' in field)) {
      throw new TypeError('compareStrategyArms: facets must be enumerable data fields.');
    }
    const value: unknown = field.value;
    if (!path && key === 'memory') {
      if (value !== undefined) {
        if (value === null || typeof value !== 'object')
          throw new TypeError('Invalid memory facet.');
        total += count(value, memoryFields, 'memory.');
      }
      continue;
    }
    if (
      !Object.hasOwn(checks, key) ||
      (value !== undefined && (typeof value !== 'string' || !checks[key](value)))
    ) {
      throw new TypeError(`compareStrategyArms: unknown or invalid facet '${path}${key}'.`);
    }
    if (value !== undefined) total++;
  }
  return total;
}
