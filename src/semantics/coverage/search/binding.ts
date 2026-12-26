/**
 * search/binding — which `resolved` entity a population value may carry.
 *
 * Pattern: one pure rule (review item N4).
 * Role:    semantics/ layer, pure.
 * Emits:   N/A.
 *
 * A tool's result may say what each population value resolved to —
 * `resolved: [{ argument, id, name?, aliases? }]`. Those words later bind a
 * claim's entity, so they may bind ONLY the entity the call was sent for:
 * an entry attaches to a sent value when its `argument` is that value's
 * argument AND the value is one of the entity's own names (`id`, `name` or an
 * alias). Store data cannot bind another entity's name: an entry for
 * `billing` never rides the item for `payments`.
 *
 * A tool may describe one entity in several entries, in any order. Entries
 * with the same `argument` and `id` are ONE entity, with the names of all of
 * them. Different ids are never joined. When entries for two ids fit one
 * value, its exact spelling goes first, and an id goes before a name.
 *
 * Names compare by the ONE case rule (`lib/normalize.ts` · `sameName`, the
 * claim comparator's own): a foldable word may differ in case; a short word,
 * a mixed-case one or anything with a digit keeps its case. Token shape
 * (plural, punctuation) decides nothing.
 */

import { sameName } from '../../../lib/normalize.js';
import type { ComposedItem, ResolvedEntity } from '../composedCoverage.js';
import type { ResolvedDeclaration } from './resultFacts.js';
import type { SearchArgument } from './types.js';

/**
 * No match leaves an ordinary unresolved value. A tie is different: the
 * tool gave contradictory identity evidence. Never select by input order.
 * An exact ID outranks a literal name, which outranks a folded spelling.
 */
export function resolvedFor(
  argument: string,
  value: unknown,
  resolved: readonly ResolvedDeclaration[] | undefined,
): ResolvedEntity | null | undefined {
  if (!resolved || (typeof value !== 'string' && typeof value !== 'number')) return;
  const sent = String(value);
  const entries = resolved.filter((r) => r.argument === argument);
  const candidates = new Set<string>();
  let best = 0;
  for (const { id, name, aliases = [] } of entries) {
    const words = name === undefined ? aliases : [name, ...aliases];
    const rank =
      id === sent
        ? 3
        : words.includes(sent)
        ? 2
        : sameName(id, sent) || words.some((word) => sameName(word, sent))
        ? 1
        : 0;
    if (!rank || rank < best) continue;
    if (rank > best) candidates.clear();
    best = rank;
    candidates.add(id);
  }
  if (!best) return;
  if (candidates.size !== 1) return null;
  const [id] = candidates;
  const same = entries.filter((r) => r.id === id);
  // Keep single-row declarations intact. Canonicalize multiple descriptions
  // of one ID so the same names also produce the same saved binding.
  if (same.length === 1) {
    const { name, aliases } = same[0];
    return { id, ...(name !== undefined && { name }), ...(aliases && { aliases: [...aliases] }) };
  }
  const names = same.flatMap((r) => (r.name === undefined ? [] : [r.name])).sort();
  const [name] = names;
  const aliases = [...new Set([...names, ...same.flatMap((r) => r.aliases ?? [])])]
    .filter((n) => n !== name)
    .sort();
  return { id, ...(name !== undefined && { name }), ...(aliases.length && { aliases }) };
}

/** Bind only the populations of the executed call. Keep conflict details
 * local. The public coverage records a missing identity without raw names. */
export function bindPopulation(
  items: readonly ComposedItem[],
  resolved: readonly ResolvedDeclaration[] | undefined,
  args: readonly SearchArgument[],
) {
  const ambiguous = new Set<string>();
  if (!resolved) return { checked: items, ambiguous };
  // A query or match also describes a population, but its words are not entity IDs.
  const eligible = new Set(args.filter((arg) => arg.role === 'population').map((arg) => arg.name));
  const checked = items.map((item): ComposedItem => {
    if (item.facet !== 'population' || item.argument === undefined || !eligible.has(item.argument))
      return item;
    const entity = resolvedFor(item.argument, item.value, resolved);
    if (entity === null) ambiguous.add(item.argument);
    return entity ? { ...item, quote: true, resolved: entity } : item;
  });
  return { checked, ambiguous };
}
