import { partKey, spellValue } from '../../../../integrity/negative-claim/readings.js';
import {
  isComposedCoverage,
  type ComposedItem,
} from '../../../../semantics/coverage/composedCoverage.js';
import { soleValue, valueText } from '../../../../semantics/coverage/search/facets.js';
import type { DeclaredCoverage } from '../../../../semantics/coverage/types.js';

// A recorded omission stays visible even when a different location supports
// a match. A library-generated page or cap constrains totals separately.
export const reportedGap = (row: DeclaredCoverage) =>
  isComposedCoverage(row)
    ? row.gaps.some((gap) => gap.kind === 'scope' || gap.kind === 'prose')
    : row.notChecked.length > 0 || row.cannotCover.length > 0;

export const gapsOf = (row: DeclaredCoverage) =>
  [...row.notChecked, ...row.cannotCover].map(({ what }) => what);

/** Whether the tool says it skipped a name, in this or another spelling of it. */
export function excludedName(row: DeclaredCoverage) {
  const excluded = new Set(gapsOf(row).map(spellValue));
  return (name: string) => excluded.has(spellValue(name));
}

/** Text by the scope comparator's value rule. An object printed as JSON is that object. */
function spellText(text: string) {
  if (/^\s*[[{]/u.test(text)) {
    try {
      return spellValue(JSON.parse(text));
    } catch {
      // Not JSON: plain words.
    }
  }
  return spellValue(text);
}

const nameKey = (name: string, argument = '') => JSON.stringify([argument, spellText(name)]);

/** One key for each name of a part of a search: its label, its value ("any" for every place), its
 * declared words and its resolved names. */
function partNames({ what, argument, value, any, said = [], resolved }: ComposedItem) {
  const names = [what, ...said, ...(any ? ['any'] : [])];
  if (value !== undefined) names.push(valueText(value), valueText(soleValue(value)));
  if (resolved)
    names.push(resolved.id, ...(resolved.name ? [resolved.name] : []), ...(resolved.aliases ?? []));
  return names.map((name) => nameKey(name, argument));
}

/** Reads the names a gap may stand for: its whole text, or the text after an argument's own name,
 * as in "log A", "log:A" and "log=A". Any other first word belongs to the name, because "web:01"
 * and "web 01" can be two places. */
function gapReader(parts: readonly ComposedItem[]) {
  const args = [...new Set(parts.map(({ argument = '' }) => argument))];
  return (text: string) => {
    const label = text.trim();
    return args.flatMap((argument) => {
      const rest = label.slice(argument.length);
      const led = label.slice(0, argument.length).toLowerCase() === argument.toLowerCase();
      const name = argument && led ? /^[\s:=]+(.+)$/su.exec(rest)?.[1] : undefined;
      return [label, ...(name ? [name] : [])].map((text) => nameKey(text, argument));
    });
  };
}

/** What the tool says it skipped, against the parts it searched. The question may write a part
 * in another way than the call. Both are names of that part when the scope comparison calls them
 * the same, so a gap can never be understood through a name and then leave the part standing. */
export function excludedFacet(row: DeclaredCoverage, question: readonly ComposedItem[] = []) {
  if (!isComposedCoverage(row)) {
    const disowned = excludedName(row);
    return ({ what }: { readonly what: string }) => disowned(what);
  }
  // A typed filter limit names values directly. Its display description
  // cannot exclude a different facet, or cancel the recorded restriction.
  const all = new Set<string>();
  const typed = new Map<string, Set<string>>();
  const prose: string[] = [];
  for (const gap of row.gaps) {
    const target = gap.bears;
    if (gap.kind === 'scope' && target && typeof target === 'object') {
      if (target.values === undefined) {
        all.add(target.filter);
        continue;
      }
      const values = typed.get(target.filter) ?? new Set<string>();
      for (const value of target.values) values.add(spellValue(value));
      typed.set(target.filter, values);
    } else if (gap.kind === 'prose' || gap.kind === 'scope') prose.push(gap.what);
  }
  const excluded = new Set(prose.flatMap(gapReader([...row.checked, ...question])));
  const asked = new Map<string, ComposedItem[]>();
  for (const item of question) {
    const key = partKey(item);
    const parts = asked.get(key) ?? [];
    parts.push(item);
    asked.set(key, parts);
  }
  return (p: ComposedItem) => {
    if (p.facet === 'filter' && p.argument !== undefined) {
      if (all.has(p.argument)) return true;
      // A match remains possible in a non-excluded member. The warning
      // remains independently of the decision about that positive match.
      const restricted = typed.get(p.argument);
      if (restricted && !p.any) {
        const sent = Array.isArray(p.value) ? p.value : [p.value];
        if (sent.length && sent.every((value) => restricted.has(spellValue(value)))) return true;
      }
    }
    return [p, ...(asked.get(partKey(p)) ?? [])]
      .flatMap(partNames)
      .some((name) => excluded.has(name));
  };
}
