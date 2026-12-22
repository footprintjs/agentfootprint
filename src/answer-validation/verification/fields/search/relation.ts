import {
  scopeRelation,
  sameValue,
  spellValue,
  type ScopeRelation,
} from '../../../../integrity/negative-claim/readings.js';
import { periodVerdict } from '../../../../semantics/coverage/period.js';
import {
  isComposedCoverage,
  type ResolvedEntity,
} from '../../../../semantics/coverage/composedCoverage.js';
import { composeChecked, valueText } from '../../../../semantics/coverage/search/facets.js';
import { readArgument } from '../../../../semantics/coverage/search/inEffect.js';
import type { SearchCall } from '../../../../semantics/coverage/search/compose.js';
import type { DeclaredCoverage } from '../../../../semantics/coverage/types.js';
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
    // The tool wrote both lists in its own words, so another name is another place.
    unplaced: false,
  };
}

interface Facet {
  readonly what: string;
  readonly facet?: string;
  readonly argument?: string;
  readonly value?: unknown;
  readonly said?: readonly string[];
  readonly resolved?: ResolvedEntity;
}

/** The ways a tool may write one part of its search: the full label, "log A", the bare
 * value, or one of the words it declared. */
function namesOf({ what, argument, value, said = [], resolved }: Facet) {
  const values = value === undefined ? [] : [valueText(value)];
  if (resolved)
    values.push(
      resolved.id,
      ...(resolved.name ? [resolved.name] : []),
      ...(resolved.aliases ?? []),
    );
  return [
    what,
    ...said,
    ...values.flatMap((v) => (argument ? [v, `${argument} ${v}`, `${argument}: ${v}`] : [v])),
  ];
}

// Use the scope comparator's name rule for each value, even if the
// argument name contains a digit (which otherwise makes a name literal).
function nameKeys(label: string) {
  const keys = [spellValue(label)];
  const text = label.trim();
  const split = text.search(/\s/u);
  if (split > 0) keys.push(JSON.stringify([text.slice(0, split), spellValue(text.slice(split))]));
  return keys;
}

function excludedFacet(row: DeclaredCoverage) {
  const gaps = [...row.notChecked, ...row.cannotCover];
  if (!isComposedCoverage(row)) {
    const exact = new Set(gaps.map(({ what }) => what));
    return ({ what }: Facet) => exact.has(what);
  }
  const excluded = new Set(gaps.flatMap(({ what }) => nameKeys(what)));
  return (p: Facet) => namesOf(p).some((name) => nameKeys(name).some((key) => excluded.has(key)));
}

/** For a declared search the library writes what was checked, from the call. A gap that the tool
 * adds in its own words may then name no part of the search, no requested place and no other
 * value of a place argument. Nobody can tell what it leaves out, so a match beside it may be
 * delivered but the general gap warning has to stay. */
function unplacedGap(
  gaps: readonly { readonly what: string }[],
  known: readonly Facet[],
  places: readonly string[],
) {
  const names = new Set(known.flatMap(namesOf).flatMap(nameKeys));
  return gaps.some(({ what }) => {
    if (nameKeys(what).some((key) => names.has(key))) return false;
    // Only a complete label with a single identifier denotes a distinct place.
    // A prefix alone cannot locate a skipped slice of a search. In particular,
    // "log: last hour of A" is no clearer than "log: A, last hour".
    return !places.some((key) => {
      const prefix = key + ': ';
      if (!what.startsWith(prefix)) return false;
      const id = what.slice(prefix.length);
      return (
        /^[a-z0-9][a-z0-9_-]*$/iu.test(id) &&
        !/^(?:any|all)$/iu.test(id) &&
        !names.has(spellValue(id))
      );
    });
  });
}

/** A place the tool gave up on leaves the search narrower. It spoils a match only when
 * no other place is left. An excluded source, subject, filter or window always does. */
export function spoiledMatch(row: DeclaredCoverage) {
  const disowned = excludedFacet(row);
  const excluded = new Set<string | undefined>();
  const remaining = new Set<string | undefined>();
  for (const item of row.checked as readonly Facet[]) {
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
  const inEffect = readings.flatMap(([arg, r]) =>
    r.kind === 'sent' || r.kind === 'default' ? [[arg.name, r.value] as const] : [],
  );
  const times = readings.flatMap(([arg, r]) => (arg.role === 'period' ? [r] : []));
  const time = row.period
    ? readTime?.(Object.fromEntries(inEffect), times, row, declaration)
    : 'same';
  if (!time) return;
  const place = relation === 'same' && row.checked.some(disowned) ? 'narrower' : relation;
  return {
    relation: spoiledMatch(row) ? 'other' : both(place, time),
    finished: row.complete === true && row.gaps.length === 0,
    missing,
    unplaced: unplacedGap(
      row.gaps.filter((gap) => gap.kind === 'prose'),
      [...row.checked, ...question],
      args.flatMap((a) => (a.role === 'population' ? [a.name] : [])),
    ),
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
