import { copyJson, ownData } from '../../../lib/boundedJson.js';
import { named, readRequest, selectorKeys, validContract } from './contract.js';
import type { FinderSelection, FinderSpec, FindingRequest } from './types.js';

const unresolved = (
  reason: Extract<FinderSelection, { kind: 'unresolved' }>['reason'],
): FinderSelection => ({ kind: 'unresolved', reason });

/** Select one exact host-declared finder. Registration order never breaks a priority tie. */
export function chooseFinder(
  input: FindingRequest,
  catalog: readonly FinderSpec[],
): FinderSelection {
  const request = readRequest(input);
  if (!request) return unresolved('invalid-request');
  if (request.origin === 'model-proposed') return unresolved('confirm-request');
  try {
    const finders = copyJson(catalog, 131072, true, 4) as readonly FinderSpec[];
    if (!Array.isArray(finders) || finders.length > 128) return unresolved('invalid-catalog');
    const ids = new Set<string>();
    let best: FinderSpec | undefined;
    let tied = false;
    for (const finder of finders) {
      ownData(finder, [...selectorKeys, 'scopes', 'id', 'tool', 'priority']);
      if (
        !validContract(finder) ||
        !named(finder.id) ||
        !named(finder.tool) ||
        !Number.isSafeInteger(finder.priority) ||
        ids.has(finder.id)
      )
        return unresolved('invalid-catalog');
      ids.add(finder.id);
      if (
        selectorKeys.some((key) => finder[key] !== request[key]) ||
        finder.scopes.length !== request.scopes.length ||
        !request.scopes.every((scope) => finder.scopes.includes(scope))
      )
        continue;
      if (!best || finder.priority > best.priority) {
        best = finder;
        tied = false;
      } else if (finder.priority === best.priority) tied = true;
    }
    if (!best) return unresolved('missing-finder');
    if (tied) return unresolved('ambiguous-finder');
    return { kind: 'selected', reason: 'exact-match', finder: best };
  } catch {
    return unresolved('invalid-catalog');
  }
}
