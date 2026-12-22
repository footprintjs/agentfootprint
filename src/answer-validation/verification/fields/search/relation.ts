import {
  scopeRelation,
  sameValue,
  type ScopeRelation,
} from '../../../../integrity/negative-claim/readings.js';
import { periodVerdict } from '../../../../semantics/coverage/period.js';
import { isComposedCoverage } from '../../../../semantics/coverage/composedCoverage.js';
import { composeChecked, valueText } from '../../../../semantics/coverage/search/facets.js';
import { readArgument } from '../../../../semantics/coverage/search/inEffect.js';
import type { SearchCall } from '../../../../semantics/coverage/search/compose.js';
import type { DeclaredCoverage } from '../../../../semantics/coverage/types.js';
import { displayPlace, type SearchField } from './plan.js';

export type Declaration = Pick<
  SearchCall,
  'resultId' | 'search' | 'dispatchedAt' | 'period' | 'hostFilled'
>;
interface Scope {
  readonly relation: ScopeRelation['relation'];
  readonly finished: boolean;
  readonly missing: readonly string[];
}

function listed(asked: readonly string[], row: DeclaredCoverage): Scope | undefined {
  if (isComposedCoverage(row)) return;
  const excluded = [...row.notChecked, ...row.cannotCover].map((item) => item.what);
  const checked = new Set(row.checked.map((item) => item.what));
  // An empty set is a subset of every request, but proves no positive.
  // A tool that also disowns a place cannot locate its match there.
  const missing = asked.filter((p) => !checked.has(p) || excluded.includes(p));
  const inside = [...checked].every((p) => asked.includes(p));
  const usable = checked.size > 0 && !excluded.some((p) => checked.has(p));
  return {
    relation: !usable
      ? 'other'
      : !missing.length
      ? inside
        ? 'same'
        : 'wider'
      : inside
      ? 'narrower'
      : 'other',
    finished: !excluded.length,
    missing,
  };
}

export function excludedFacet(row: DeclaredCoverage) {
  // A match depends on every checked facet, including source and filters.
  // Only a population can also be excluded by its bare place name.
  const excluded = new Set([...row.notChecked, ...row.cannotCover].map((item) => item.what));
  return (p: { what: string; facet?: string; value?: unknown }) =>
    excluded.has(p.what) ||
    (p.facet === 'population' && p.value !== undefined && excluded.has(valueText(p.value)));
}

function composed(
  asked: Readonly<Record<string, unknown>>,
  row: DeclaredCoverage,
  declaration?: Declaration,
): Scope | undefined {
  if (
    !declaration ||
    !isComposedCoverage(row) ||
    row.composed !== 'local' ||
    row.resultId !== declaration.resultId ||
    row.overclaim?.length
  )
    return;
  const { search, hostFilled, period, dispatchedAt } = declaration;
  const disowned = excludedFacet(row);
  // Paging, caps and output formatting do not define the population. Their
  // limits remain gaps on the actual row, even when both scopes are equal.
  const args = search.arguments.filter(({ role }) => !['page', 'cap', 'inert'].includes(role));
  if (Object.keys(asked).some((key) => !args.some((arg) => arg.name === key))) return;
  const readings = args.map((arg) => [arg, readArgument(arg, asked, hostFilled)] as const);
  if (
    readings.some(
      ([arg, r]) =>
        r.kind === 'empty' ||
        r.kind === 'unsent' ||
        ((r.kind === 'host' || r.kind === 'credential') && Object.hasOwn(asked, arg.name)),
    )
  )
    return;
  const question = composeChecked({ search, readings, period, dispatchedAt });
  const { relation } = scopeRelation(
    { toolName: row.toolName, arguments: {}, row },
    { toolName: row.toolName, arguments: {}, scope: question },
    undefined,
  );
  // Only explicitly requested population names are displayable. Never
  // repeat another filter, a default or a tool's free-form explanation.
  const missing = question.flatMap((item) =>
    item.facet === 'population' &&
    item.from === 'call' &&
    args.some((a) => a.name === item.argument && a.role === 'population') &&
    displayPlace(item.value) &&
    !row.checked.some(
      (p) =>
        p.facet === 'population' &&
        !disowned(p) &&
        p.argument === item.argument &&
        (p.any || sameValue(p.value, item.value)),
    )
      ? [item.value]
      : [],
  );
  return {
    relation: row.checked.some(disowned) ? 'other' : relation,
    finished: row.complete === true && row.gaps.length === 0,
    missing,
  };
}

const rules = {
  absence: { finished: true, allowed: ['same', 'wider'] },
  existence: { finished: false, allowed: ['same', 'narrower'] },
  total: { finished: true, allowed: ['same'] },
};

/** Only after the scalar matched the reading. This rule can withhold, never grant a pass. */
export function searchLimit(
  field: SearchField,
  value: unknown,
  row?: DeclaredCoverage,
  declaration?: Declaration,
  status?: SearchCall['status'],
) {
  if (row?.kind === 'absence') return { reason: 'search-coverage-required' };
  if (!row || row.kind !== 'ledger') return { reason: 'search-unrecorded' };
  let period: ReturnType<typeof periodVerdict> = 'covered';
  try {
    if (row.period !== undefined) period = periodVerdict(row.period);
  } catch {
    // A masked or malformed period cannot establish the scope.
    return { reason: 'search-scope-unavailable' };
  }
  const asked = field.asked;
  const scope = Array.isArray(asked)
    ? !declaration && listed(asked, row)
    : composed(asked as Readonly<Record<string, unknown>>, row, declaration);
  if (!scope) return { reason: 'search-scope-unavailable' };
  const nothing =
    field.nothingFound ??
    (field.kind === 'boolean' ? false : field.kind === 'count' ? 0 : undefined);
  const rule =
    value === nothing ? rules.absence : field.kind === 'boolean' ? rules.existence : rules.total;
  const reason =
    period === 'not-held' || (status === 'absent' && rule !== rules.absence)
      ? 'search-other'
      : rule.finished &&
        (!scope.finished || period !== 'covered' || status === 'partial' || status === 'pending')
      ? 'search-incomplete'
      : rule.allowed.includes(scope.relation)
      ? undefined
      : 'search-' + scope.relation;
  return reason ? { reason, missing: scope.missing } : undefined;
}
