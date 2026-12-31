/**
 * A call without any input streams one empty fragment and no JSON at all. The
 * same call without streaming carries `input: {}`. So zero bytes mean `{}`, but
 * only for a tool whose declaration, as it is sent, requires nothing.
 */
type Tool = { readonly name: string; readonly input_schema: Record<string, unknown> };

/** What a declaration may hold and still allow `{}`. Any other keyword may forbid it. */
const ALLOWS_EMPTY: ReadonlySet<string> = new Set([
  // Looked at one by one below.
  'type',
  'properties',
  'required',
  // They judge only properties that are there.
  'additionalProperties',
  'propertyNames',
  // They name something, or describe it.
  '$schema',
  '$id',
  'id',
  '$defs',
  'definitions',
  '$comment',
  'title',
  'description',
  'default',
  'examples',
  'deprecated',
]);

function record(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return (proto === null || proto === Object.prototype) && !('toJSON' in value);
}

export function emptyObject(value: unknown): boolean {
  return record(value) && Object.keys(value).length === 0;
}

/** A keyword that holds `undefined` is never sent, so it says nothing here either. */
function requiresNothing(schema: unknown): boolean {
  if (!record(schema)) return false;
  const { type, properties = {}, required = [] } = schema;
  return (
    type === 'object' &&
    record(properties) &&
    Array.isArray(required) &&
    required.length === 0 &&
    Object.keys(schema).every((key) => schema[key] === undefined || ALLOWS_EMPTY.has(key))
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
