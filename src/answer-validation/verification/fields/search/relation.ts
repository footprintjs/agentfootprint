import {
  partKey,
  scopeRelation,
  type ScopeRelation,
} from '../../../../integrity/negative-claim/readings.js';
import { periodVerdict } from '../../../../semantics/coverage/period.js';
import {
  isComposedCoverage,
  type ComposedItem,
} from '../../../../semantics/coverage/composedCoverage.js';
import { composeChecked } from '../../../../semantics/coverage/search/facets.js';
import { readArgument } from '../../../../semantics/coverage/search/inEffect.js';
import type { SearchCall } from '../../../../semantics/coverage/search/compose.js';
import type { DeclaredCoverage } from '../../../../semantics/coverage/types.js';
import { excludedFacet, excludedName, gapsOf, reportedGap } from './gaps.js';
import type { readTime as compareReadTime } from './readTime.js';
import { displayPlace, type SearchField } from './plan.js';

export type Declaration = Pick<
  SearchCall,
  'resultId' | 'search' | 'dispatchedAt' | 'period' | 'hostFilled'
>;
interface Scope {
  readonly relation: ScopeRelation['relation'];
  readonly finished: boolean;
  readonly missing: readonly string[];
  readonly unplaced: boolean;
}

function listed(asked: readonly string[], row: DeclaredCoverage): Scope | undefined {
  if (isComposedCoverage(row)) return;
  // Only the exact name earns credit. An exclusion counts in any spelling.
  const checked = new Set(row.checked.map((item) => item.what));
  const disowned = excludedName(row);
  // An empty set is a subset of every request, but proves no positive.
  // A tool that also disowns a place cannot locate its match there.
  const missing = asked.filter((p) => !checked.has(p) || disowned(p));
  const inside = [...checked].every((p) => asked.includes(p));
  const usable = checked.size > 0 && ![...checked].some(disowned);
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
    finished: !gapsOf(row).length,
    missing,
    unplaced: reportedGap(row),
  };
}

/** A place the tool gave up on leaves the search narrower. It spoils a match only when
 * no other place is left. An excluded source, subject, filter or window always does. */
export function spoiledMatch(row: DeclaredCoverage, disowned = excludedFacet(row)) {
  const excluded = new Set<string | undefined>();
  const remaining = new Set<string | undefined>();
  for (const item of row.checked as readonly ComposedItem[]) {
    if (disowned(item)) {
      if (item.facet !== 'population') return true;
      excluded.add(item.argument);
    } else if (item.facet === 'population') {
      remaining.add(item.argument);
    }
  }
  return [...excluded].some((name) => !remaining.has(name));
}

function both(a: ScopeRelation['relation'], b: ScopeRelation['relation']) {
  return b === 'same' || a === b ? a : a === 'same' ? b : 'other';
}

function composed(
  readTime: typeof compareReadTime | undefined,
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
  const disowned = excludedFacet(row, question);
  const { relation } = scopeRelation(
    { toolName: row.toolName, arguments: {}, row },
    { toolName: row.toolName, arguments: {}, scope: question },
    undefined,
  );
  const read = row.checked.filter((p) => !disowned(p));
  const keys = new Set(read.map(partKey));
  const everywhere = new Set(read.flatMap((p) => (p.any ? [p.argument] : [])));
  // Only explicitly requested population names are displayable. Never
  // repeat another filter, a default or a tool's free-form explanation.
  const missing = question.flatMap((item) =>
    item.facet === 'population' &&
    item.from === 'call' &&
    args.some((a) => a.name === item.argument && a.role === 'population') &&
    displayPlace(item.value) &&
    !everywhere.has(item.argument) &&
    !keys.has(partKey(item))
      ? [item.value]
      : [],
  );
  const inEffect = readings.flatMap(([arg, r]) =>
    r.kind === 'sent' || r.kind === 'default' ? [[arg.name, r.value] as const] : [],
  );
  const times = readings.flatMap(([arg, r]) => (arg.role === 'period' ? [r] : []));
  const time = row.period
    ? readTime?.(Object.fromEntries(inEffect), times, row, declaration)
    : 'same';
  if (!time) return;
  const place = relation === 'same' && read.length < row.checked.length ? 'narrower' : relation;
  return {
    relation: spoiledMatch(row, disowned) ? 'other' : both(place, time),
    finished: row.complete === true && row.gaps.length === 0,
    missing,
    // The warning belongs to the observation. No interpretation of a
    // description may waive it. Mechanical limits such as paging continue
    // to constrain totals and absence independently of a positive match.
    unplaced: reportedGap(row),
  };
}

const rules = {
  absence: { finished: true, allowed: ['same', 'wider'] },
  existence: { finished: false, allowed: ['same', 'narrower'] },
  total: { finished: true, allowed: ['same'] },
};

/** Only after the scalar matched the reading. This rule can withhold, never grant a pass. */
export function searchLimit(
  readTime: typeof compareReadTime | undefined,
  field: SearchField,
  value: unknown,
  row?: DeclaredCoverage,
  declaration?: Declaration,
  status?: SearchCall['status'],
): { reason?: string; missing?: readonly string[]; unplaced?: true } | undefined {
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
    : composed(readTime, asked as Readonly<Record<string, unknown>>, row, declaration);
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
  if (reason) return { reason, missing: scope.missing };
  return scope.unplaced ? { unplaced: true } : undefined;
}
