/** @inline */
export type SupportSource =
  | 'application'
  | 'served'
  | 'served-rewrite'
  | 'target'
  | 'host-read'
  | 'parent-read';

export function displayField(path: unknown): string | undefined {
  if (typeof path !== 'string' || !/^\/[A-Za-z][A-Za-z0-9_-]{0,47}$/u.test(path)) return;
  const field = path.slice(1);
  if (/^(?:redacted|withheld|unknown|constructor|prototype)$/iu.test(field)) return;
  return field;
}

// Classify an enrolled comparison the same way on delivery and on replay.
// Source labels alone do not prove that a comparison took place.
export function comparisonSource(
  source: unknown,
  reason: unknown,
  id: string,
): SupportSource | undefined {
  if (source === 'host-read' || source === 'parent-read')
    return reason === 'matches-read' ? source : undefined;
  if (source !== 'served') return;
  if (reason === 'matches-served') return 'served';
  if (reason === 'matches-rewrite') return 'served-rewrite';
  if (reason === 'matches-target' && id.startsWith('target-answer:')) return 'target';
  return;
}
