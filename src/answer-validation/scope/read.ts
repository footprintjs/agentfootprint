/** Rebuild the scope of Known from the positive rows in this report only. */
import { scopeBinding } from './coverage.js';
import { creditOf, type AdmittedCheck } from './comparison.js';
import { isPlaceholder } from '../../redaction/marker.js';
import { comparisonSource, displayField, type SupportSource } from './fields.js';

const labels: Record<SupportSource, string> = {
  application: 'the app’s check',
  served: 'the tool message sent to the model',
  'served-rewrite': 'the rewritten tool message sent to the model',
  'host-read': 'the app’s tool reading',
  'parent-read': 'the app’s parent reading',
  target: 'the requested target',
};

export interface KnownScope {
  readonly fields: readonly {
    readonly field: string;
    readonly sources: readonly SupportSource[];
    readonly checkIndexes: readonly number[];
  }[];
  readonly summary: string;
}

function own(record: unknown, name: string): unknown {
  if (!record || typeof record !== 'object') return;
  return Object.getOwnPropertyDescriptor(record, name)?.value;
}

export function knownScope(report: unknown, digest: string): { scope?: KnownScope } {
  if (
    !/^sha-256:[0-9a-f]{64}$/u.test(digest) ||
    own(report, 'candidateDigest') !== digest ||
    own(report, 'schemaAccepted') !== true ||
    own(report, 'status') !== 'passed' ||
    own(report, 'mode') !== 'enforce' ||
    own(report, 'failed') !== 0 ||
    own(report, 'unreachable') !== 0
  )
    return {};
  const checks = own(report, 'checks');
  if (!Array.isArray(checks)) return {};
  const count = own(report, 'checked');
  if (
    typeof count !== 'number' ||
    !Number.isSafeInteger(count) ||
    count < 1 ||
    count > checks.length
  )
    return {};
  const inventory = own(report, 'comparisons');
  if (inventory !== undefined && own(inventory, 'scopeDigest') !== scopeBinding(checks)) return {};
  const groups = new Map<string, { sources: Set<SupportSource>; indexes: number[] }>();
  for (let i = 0; i < checks.length; i++) {
    const row = own(checks, String(i));
    const id = own(row, 'id');
    if (typeof id !== 'string' || !id || isPlaceholder(id) || id.startsWith('agent:')) continue;
    if (own(row, 'disposition') !== 'checked-pass') continue;
    const field = displayField(own(row, 'path'));
    if (!field || creditOf(row as AdmittedCheck, '/' + field) !== 'support') continue;
    const category = own(row, 'supportSource');
    const via =
      category === 'application'
        ? category
        : comparisonSource(own(report, 'toolFieldSource'), own(row, 'reason'), id);
    if (!field || !via || via !== category) continue;
    const group = groups.get(field) ?? {
      sources: new Set<SupportSource>(),
      indexes: [] as number[],
    };
    group.sources.add(via);
    group.indexes.push(i);
    groups.set(field, group);
  }
  if (!groups.size) return {};
  const fields = Array.from(groups, ([field, group]) => ({
    field,
    sources: [...group.sources],
    checkIndexes: group.indexes,
  }));
  const summary = fields
    .map(
      ({ field, sources }) =>
        'Known for ' + field + ' under ' + sources.map((s) => labels[s]).join(' and ') + '.',
    )
    .join(' ');
  return { scope: { fields, summary } };
}
