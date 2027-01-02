/**
 * Validate the final state of this visit before it crosses the read boundary.
 * No default for formatted. A missing output and a deliberate [] differ.
 * Errors describe shapes only. They never echo note text or invalid role values.
 */
function shape(value: unknown): string {
  if (value === undefined) return 'missing';
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'string' && !value.trim()) return 'blank string';
  return typeof value;
}

function refuse(site: string, expected: string, value: unknown): never {
  throw new TypeError(`${site}: expected ${expected}, found ${shape(value)}.`);
}

export function handoverCount(id: string, value: unknown): Record<string, number> {
  const site = `flowchartAsMemory('${id}').formatted`;
  if (!Array.isArray(value)) refuse(site, 'a list of messages or []', value);
  // Check by index so an array with a hole cannot pass as an empty handover.
  for (let index = 0; index < value.length; ++index) {
    const item: unknown = value[index];
    const path = `${site}[${index}]`;
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      refuse(path, 'a message with role and content', item);
    }
    const role = 'role' in item ? item.role : undefined;
    if (role !== 'system' && role !== 'assistant' && role !== 'user') {
      refuse(`${path}.role`, 'system, assistant or user', role);
    }
    const content = 'content' in item ? item.content : undefined;
    if (typeof content !== 'string' || !content.trim()) {
      refuse(`${path}.content`, 'nonblank text', content);
    }
  }
  return { [`memoryHandoverCount_${id}`]: value.length };
}
