import type { AblationSpec } from '../types.js';

function check(value: unknown): asserts value {
  if (!value) throw new TypeError('Expected a typed removal with nonempty identifiers.');
}

function ids(raw: readonly string[]): readonly string[] {
  check(Array.isArray(raw));
  const copy = Array.from(raw);
  check(copy.length && copy.every((id) => typeof id === 'string' && id.trim()));
  return Object.freeze(copy);
}

/** Key and runner see the same detached values, even across a baseline await. */
function snapshot(spec: AblationSpec): AblationSpec {
  const kind = spec.kind;
  const keys = Reflect.ownKeys(spec);
  const fields = (...names: string[]) =>
    check(
      keys.length === names.length + 1 &&
        keys.includes('kind') &&
        names.every((name) => keys.includes(name)),
    );
  switch (kind) {
    case 'tool':
      fields('ignoredTools');
      return { kind, ignoredTools: ids(spec.ignoredTools) };
    case 'memory':
      fields('excludeMemoryIds');
      return { kind, excludeMemoryIds: ids(spec.excludeMemoryIds) };
    case 'injection':
      fields('excludeInjectionIds');
      return { kind, excludeInjectionIds: ids(spec.excludeInjectionIds) };
    case 'arg': {
      fields('source', 'note');
      const { source, note } = spec;
      check(typeof source === 'string' && source.trim() && typeof note === 'string');
      return { kind, source, note };
    }
    default:
      throw new TypeError('Unknown ablation kind.');
  }
}

export function snapshotRemovals(specs: readonly AblationSpec[]): readonly AblationSpec[] {
  check(Array.isArray(specs));
  return Object.freeze(Array.from(specs, (spec) => Object.freeze(snapshot(spec))));
}
