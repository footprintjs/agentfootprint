/**
 * findings/plainJson — the three checks every `_findings` reader makes on a
 * value the model wrote: a plain object, an own key, a member of a fixed
 * vocabulary. Never coerces.
 */

export type PlainObject = Readonly<Record<string, unknown>>;

export function isPlainObject(value: unknown): value is PlainObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function hasOwn(value: PlainObject, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

export function isOneOf<T extends string>(value: unknown, vocabulary: readonly T[]): value is T {
  return typeof value === 'string' && (vocabulary as readonly string[]).includes(value);
}
