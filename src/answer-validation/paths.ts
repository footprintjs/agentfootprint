/** Own JSON Pointer traversal shared by validation and verifier selection. */
export function readRequiredPaths(value: unknown, maximum: number): readonly string[] | undefined {
  if (value === undefined) return undefined;
  const bad = () =>
    new Error('answerValidation.requiredPaths must list distinct non-root JSON Pointers.');
  if (!Array.isArray(value) || value.length === 0 || value.length > maximum) throw bad();
  const paths = new Set<string>();
  for (let index = 0; index < value.length; index++) {
    const slot = Object.getOwnPropertyDescriptor(value, index);
    const path: unknown = slot !== undefined && 'value' in slot ? slot.value : undefined;
    if (
      typeof path !== 'string' ||
      path.length > 256 ||
      !path.startsWith('/') ||
      /~(?![01])/u.test(path) ||
      paths.has(path)
    )
      throw bad();
    paths.add(path);
  }
  return Object.freeze([...paths]);
}

export function candidateAt(candidate: unknown, path: string): unknown {
  let value = candidate;
  for (const part of path.slice(1).split('/')) {
    const key = part.replace(/~1/g, '/').replace(/~0/g, '~');
    if (
      value === null ||
      typeof value !== 'object' ||
      (Array.isArray(value) && !/^(0|[1-9]\d*)$/u.test(key)) ||
      !Object.hasOwn(value, key)
    )
      return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}
