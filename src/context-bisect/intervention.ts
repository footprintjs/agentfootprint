import { suspectLabel, verdictFor } from './ablation.js';
import type { assessBaseline } from './baseline.js';
import type { AblationSpec, Suspect } from './types.js';

/** Equality follows the typed runner input, including order and array boundaries.
 * A runtime stage can contribute multiple removals, or repeat one from another stage. */
export function interventionKey(spec: AblationSpec): string {
  switch (spec.kind) {
    case 'tool':
      return JSON.stringify([spec.kind, spec.ignoredTools]);
    case 'injection':
      return JSON.stringify([spec.kind, spec.excludeInjectionIds]);
    case 'memory':
      return JSON.stringify([spec.kind, spec.excludeMemoryIds]);
    case 'arg':
      return JSON.stringify([spec.kind, spec.source, spec.note]);
  }
}

/** Keep the highest-ranked occurrence of each removable intervention. */
export function distinctRemovals(suspects: readonly Suspect[]): Suspect[] {
  const seen = new Set<string>();
  return suspects.filter(({ ablation }) => {
    if (!ablation || ablation.kind === 'arg') return false;
    const key = interventionKey(ablation);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Reserve distinct controls before filling spare display slots with aliases. */
export function rankedRows(rows: Suspect[], limit: number, controls: number): Suspect[] {
  if (rows.length <= limit || !controls) return rows.slice(0, limit);
  const keep = new Set(distinctRemovals(rows).slice(0, Math.min(controls, limit)));
  for (const row of rows) {
    if (keep.size >= limit) break;
    keep.add(row);
  }
  return rows.filter((row) => keep.has(row));
}

/** Project the same measured evidence back to each writer, preserving its own provenance. */
export function mapRemovalResults(
  ranked: readonly Suspect[],
  measured: readonly Suspect[],
  baseline: ReturnType<typeof assessBaseline>,
) {
  const results = new Map<string, Suspect>();
  for (const row of measured) if (row.ablation) results.set(interventionKey(row.ablation), row);
  return ranked.map((suspect) => {
    const match = suspect.ablation && results.get(interventionKey(suspect.ablation));
    if (!match?.runs) return suspect;
    const verdict = verdictFor(
      suspectLabel(suspect),
      match.runs,
      baseline.baselineCheck.stable,
      'ablating',
      baseline,
    );
    return { ...suspect, runs: match.runs, verdict, ...(match.cost && { cost: match.cost }) };
  });
}
