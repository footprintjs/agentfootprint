/**
 * Copy each declared occurrence once by index. Array iteration helpers such as
 * map and some skip holes, which could silently omit a protected prompt piece.
 */
export function promptOccurrences<T>(
  values: readonly T[],
  field: 'systemOrder' | 'systemPieces',
): T[] {
  if (!Array.isArray(values)) throw new TypeError(`${field} must be an array`);
  const result: T[] = [];
  const length = values.length;
  for (let i = 0; i < length; i++) {
    if (!Object.hasOwn(values, i)) throw new TypeError(`${field} is missing occurrence ${i}`);
    result.push(values[i]);
  }
  return result;
}
