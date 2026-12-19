import { copyJson, ownData } from '../../../lib/boundedJson.js';
import { isPlaceholder } from '../../../redaction/marker.js';
import { timestamp } from '../../verification/observation/compare.js';
import type { FinderSpec, FindingRequest } from './types.js';

export function named(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 256 &&
    value.trim() === value &&
    !isPlaceholder(value)
  );
}

export function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function validWindow(value: FindingRequest['window']) {
  const { start, end } = ownData(value, ['start', 'end']);
  return timestamp(start) && timestamp(end) && start < end;
}

export const selectorKeys = [
  'task',
  'version',
  'metric',
  'intent',
  'revision',
  'unit',
  'predicate',
] as const;

// Only called after copyJson, so sparse or decorated arrays have already been refused.
export function validContract(value: FindingRequest | FinderSpec) {
  const { scopes, intent } = value;
  return (
    selectorKeys.every((key) => named(value[key])) &&
    (intent === 'existence' || intent === 'measurement') &&
    Array.isArray(scopes) &&
    scopes.length > 0 &&
    scopes.length <= 32 &&
    scopes.every(named) &&
    new Set(scopes).size === scopes.length
  );
}

export function readRequest(value: FindingRequest) {
  try {
    const request = copyJson(value, 32768, true, 3) as FindingRequest;
    ownData(request, [...selectorKeys, 'scopes', 'id', 'origin', 'subject', 'window', 'maxAgeMs']);
    if (
      validContract(request) &&
      named(request.id) &&
      named(request.subject) &&
      validWindow(request.window) &&
      (request.maxAgeMs === undefined || count(request.maxAgeMs)) &&
      ['app', 'user-confirmed', 'model-proposed'].includes(request.origin)
    )
      return request;
  } catch {
    // Invalid data must not activate any route.
  }
  return undefined;
}
