import { copyJson } from '../../../lib/boundedJson.js';
import { readSemantics, semanticsForModel } from '../../../semantics/envelope.js';

export interface FactSelection {
  readonly field: string;
  readonly entity: string;
}

/** Plain facts-like data cannot stand in for a recognized semantic declaration.
 * Only the selected numeric fact is read. The original projection also pins its
 * provenance and scope, which could otherwise be changed around the same value. */
export function originalFact(selection: FactSelection, result: unknown) {
  try {
    const declared = readSemantics(copyJson(result, 128 * 1024, true));
    if (
      !declared ||
      declared.series?.some((p) => p.entity === selection.entity && p.metric === selection.field)
    )
      return;
    const model = semanticsForModel(declared);
    const row = selectFact(selection, model);
    if (row) return { entity: row.entity, body: JSON.stringify(model) };
  } catch {
    // No enrollment on malformed, accessor-bearing or over-limit data.
  }
  return;
}

/** The provider and pre-hook views are compact data, never the original marker. */
export function selectFact({ entity, field }: FactSelection, model: unknown) {
  const rows = (model as { facts?: unknown } | null)?.facts;
  if (!Array.isArray(rows)) return;
  const found = rows.filter((row) => row?.entity === entity && Object.hasOwn(row, field));
  if (
    found.length !== 1 ||
    typeof found[0][field] !== 'number' ||
    !Number.isFinite(found[0][field])
  )
    return;
  return { entity, [field]: found[0][field] as number };
}
