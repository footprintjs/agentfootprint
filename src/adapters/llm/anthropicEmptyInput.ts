/** Only an exact, closed declaration makes zero argument bytes unambiguous. */
type Tool = { readonly name: string; readonly input_schema: Record<string, unknown> };

function record(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return (proto === null || proto === Object.prototype) && !('toJSON' in value);
}

export function emptyObject(value: unknown): boolean {
  return record(value) && Object.keys(value).length === 0;
}

function takesNoArguments(schema: unknown): boolean {
  return (
    record(schema) &&
    schema.type === 'object' &&
    schema.additionalProperties === false &&
    emptyObject(schema.properties) &&
    (!Object.hasOwn(schema, 'required') ||
      (Array.isArray(schema.required) && schema.required.length === 0)) &&
    Object.keys(schema).every((key) =>
      ['type', 'properties', 'additionalProperties', 'required'].includes(key),
    )
  );
}

/** Snapshot eligible names before sending. Duplicate names are ambiguous. */
export function argumentlessTools(tools: readonly Tool[] = []): ReadonlySet<string> {
  const eligible = new Set<string>();
  const seen = new Set<string>();
  for (const { name, input_schema } of tools) {
    if (seen.has(name)) eligible.delete(name);
    else if (name && takesNoArguments(input_schema)) eligible.add(name);
    seen.add(name);
  }
  return eligible;
}
