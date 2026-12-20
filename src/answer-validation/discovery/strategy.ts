import { ownData, readOwnList } from '../../lib/boundedJson.js';
import { named } from './policy/contract.js';
import type { FindingHost, FindingPlan, RecoveryStrategy } from './types.js';

/** Reviewed public labels. No free-form plugin messages enter a proof. */
export function strategyName(value: unknown): value is string {
  return named(value) && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(value);
}

function requireConfig(ok: unknown): asserts ok {
  if (!ok) throw new TypeError('Invalid recovery strategy configuration.');
}

/** Capture callbacks and exact versions before lazy loading or any read. */
export function bindStrategies(plan: FindingPlan, host: FindingHost): readonly RecoveryStrategy[] {
  const pins = plan.recoveryOverrides === undefined ? [] : plan.recoveryOverrides;
  requireConfig(Array.isArray(pins) && pins.length <= plan.requests.length);
  const facts = new Set(plan.requests.map(({ id }) => id));
  for (const pin of pins) {
    const entry = ownData(pin, ['factId', 'strategy', 'version']);
    requireConfig(
      named(entry.factId) &&
        facts.delete(entry.factId) &&
        strategyName(entry.strategy) &&
        strategyName(entry.version),
    );
  }

  const property = Object.getOwnPropertyDescriptor(host, 'recoveryStrategies');
  if (!property) {
    requireConfig(!('recoveryStrategies' in host));
    return [];
  }
  requireConfig('value' in property);
  if (property.value === undefined) return [];
  const list = readOwnList(property.value, 64);
  requireConfig(list && !list.unread);
  const catalog: RecoveryStrategy[] = [];
  for (const item of list.entries) {
    const { id, version, priority, matches, choose } = ownData(item, [
      'id',
      'version',
      'priority',
      'matches',
      'choose',
    ]);
    requireConfig(
      strategyName(id) &&
        strategyName(version) &&
        typeof priority === 'number' &&
        Number.isSafeInteger(priority) &&
        typeof matches === 'function' &&
        typeof choose === 'function' &&
        !catalog.some((entry) => entry.id === id && entry.version === version),
    );
    catalog.push(
      Object.freeze({
        id,
        version,
        priority,
        matches: matches as RecoveryStrategy['matches'],
        choose: choose as RecoveryStrategy['choose'],
      }),
    );
  }
  return Object.freeze(catalog);
}
