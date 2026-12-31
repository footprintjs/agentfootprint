/**
 * A call without any input streams one empty fragment and no JSON at all. The
 * same call without streaming carries `input: {}`. So zero bytes mean `{}`, but
 * only for a tool whose own declaration requires nothing.
 */
type Tool = { readonly name: string; readonly input_schema: Record<string, unknown> };

/** What a declaration may hold beside `required` and still allow `{}`. Any other keyword may forbid it. */
const ALLOWS_EMPTY: ReadonlySet<string> = new Set([
  'type',
  'properties',
  'additionalProperties',
  'required',
  'title',
  'description',
  '$schema',
  '$defs',
  'definitions',
]);

function record(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return (proto === null || proto === Object.prototype) && !('toJSON' in value);
}

export function emptyObject(value: unknown): boolean {
  return record(value) && Object.keys(value).length === 0;
}

function requiresNothing(schema: unknown): boolean {
  return (
    record(schema) &&
    schema.type === 'object' &&
    (!Object.hasOwn(schema, 'properties') || record(schema.properties)) &&
    (!Object.hasOwn(schema, 'required') ||
      (Array.isArray(schema.required) && schema.required.length === 0)) &&
    Object.keys(schema).every((key) => ALLOWS_EMPTY.has(key))
  );
}

/** Snapshot eligible names before sending. Duplicate names are ambiguous. */
export function toolsWithoutRequiredInput(tools: readonly Tool[] = []): ReadonlySet<string> {
  const eligible = new Set<string>();
  const seen = new Set<string>();
  for (const { name, input_schema } of tools) {
    if (seen.has(name)) eligible.delete(name);
    else if (name && requiresNothing(input_schema)) eligible.add(name);
    seen.add(name);
  }
  return eligible;
}
