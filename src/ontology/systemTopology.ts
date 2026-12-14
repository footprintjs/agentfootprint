/** One level of a system design. IDs are local to this level. Each edge joins
 * two of its nodes. Child factories return trusted declarations synchronously. */
export interface SystemTopologyLevel {
  readonly nodes: readonly {
    readonly id: string;
    readonly label: string;
    readonly children?: () => SystemTopologyLevel;
  }[];
  readonly edges?: readonly {
    readonly id: string;
    readonly label: string;
    readonly from: string;
    readonly to: string;
  }[];
}

/** An explicit host grant for a fully qualified ID. A node and permission
 * to inspect its children are separate. Only literal true grants access. */
export type SystemTopologyAccess = (
  kind: 'system' | 'node' | 'children' | 'edge',
  id: string,
) => boolean;

/** A detached, data-only level. Use node IDs directly with drill.
 * The model receives the same design only if the host supplies the JSON. */
export interface SystemTopologyView {
  readonly kind: 'design';
  readonly caveat: string;
  readonly id: string;
  readonly nodes: readonly {
    readonly id: string;
    readonly label: string;
    readonly expandable?: true;
  }[];
  readonly edges: NonNullable<SystemTopologyLevel['edges']>;
  /** Serialized view, excluding this field. */
  readonly model: string;
}

/** Read the visible spine or open a single level by its parent's full ID.
 * @beta
 */
export interface SystemTopology {
  readonly spine: (allow: SystemTopologyAccess) => SystemTopologyView | undefined;
  readonly drill: (path: string, allow: SystemTopologyAccess) => SystemTopologyView | undefined;
}

const MAX_DEPTH = 6;
const MAX_ID = 64;

function validId(id: string): boolean {
  return typeof id === 'string' && id.length <= MAX_ID && /^[A-Za-z][A-Za-z0-9_.-]*$/.test(id);
}

// A slash cannot occur in a local ID. Resolve both endpoints against this
// level before adding the prefix, so an edge cannot join unrelated branches.
function prepare(parent: string, level: SystemTopologyLevel) {
  const { nodes, edges = [] } = level;
  if (!Array.isArray(nodes) || nodes.length > 32 || !Array.isArray(edges) || edges.length > 64) {
    throw new TypeError('A system topology level requires at most 32 nodes and 64 edges.');
  }
  const ids = new Set<string>();
  function qualify(id: string, label: string) {
    if (!validId(id) || ids.has(id)) {
      throw new TypeError(
        'Expected distinct identifier-safe node and edge IDs of up to 64 characters.',
      );
    }
    if (
      typeof label !== 'string' ||
      label.length > 128 ||
      !label.trim() ||
      /[\p{Cc}\p{Zl}\p{Zp}]/u.test(label)
    ) {
      throw new TypeError('Expected a single-line topology label of up to 128 characters.');
    }
    ids.add(id);
    return parent + '/' + id;
  }

  const items = new Map<string, SystemTopologyLevel['nodes'][number]>();
  for (const { id, label, children } of nodes) {
    if (children !== undefined && typeof children !== 'function') {
      throw new TypeError('Expected a topology child factory.');
    }
    const path = qualify(id, label);
    items.set(path, { id: path, label, children });
  }
  const links: SystemTopologyView['edges'][number][] = [];
  for (const { id, label, from, to } of edges) {
    if (
      !validId(from) ||
      !validId(to) ||
      !items.has(parent + '/' + from) ||
      !items.has(parent + '/' + to)
    ) {
      throw new TypeError('Each topology edge endpoint must name a node at this level.');
    }
    links.push(
      Object.freeze({
        id: qualify(id, label),
        label,
        from: parent + '/' + from,
        to: parent + '/' + to,
      }),
    );
  }
  return { id: parent, items, links };
}

function project(level: ReturnType<typeof prepare>, allow: SystemTopologyAccess, depth: number) {
  const nodes: SystemTopologyView['nodes'][number][] = [];
  const visible = new Set<string>();
  for (const { id, label, children } of level.items.values()) {
    if (allow('node', id) !== true) continue;
    visible.add(id);
    const expand = depth < MAX_DEPTH && children && allow('children', id) === true;
    nodes.push(Object.freeze(expand ? { id, label, expandable: true as const } : { id, label }));
  }
  const edges = level.links.filter(
    ({ id, from, to }) => visible.has(from) && visible.has(to) && allow('edge', id) === true,
  );
  const data = {
    kind: 'design' as const,
    caveat:
      'Declared links are possibilities only. This design contains no measurements or observed routes.',
    id: level.id,
    nodes: Object.freeze(nodes),
    edges: Object.freeze(edges),
  };
  return Object.freeze({ ...data, model: JSON.stringify(data) });
}

/**
 * Build a lazy system design for a diagram and optional model context.
 * Each request checks the system and full path, then resolves only its
 * ancestors. Missing, denied and out-of-range paths return undefined.
 * Invalid declarations throw when first read. No automatic model injection,
 * observation, tool execution or permission cache.
 *
 * @beta
 */
export function defineSystemTopology(
  spec: SystemTopologyLevel & { readonly id: string },
): SystemTopology {
  const { id } = spec;
  if (!validId(id))
    throw new TypeError('Expected an identifier-safe system ID of up to 64 characters.');
  const root = prepare(id, spec);

  function read(path: readonly string[], allow: SystemTopologyAccess) {
    const admitted = () =>
      allow('system', id) === true &&
      path.every((key) => allow('node', key) === true && allow('children', key) === true);
    let level = root;
    for (const key of path) {
      if (!admitted()) return;
      const factory = level.items.get(key)?.children;
      if (!factory) return;
      level = prepare(key, factory());
    }
    if (!admitted()) return;
    const view = project(level, allow, path.length);
    return admitted() ? view : undefined;
  }

  function drill(path: string, allow: SystemTopologyAccess) {
    if (typeof path !== 'string' || path.length > (MAX_ID + 1) * (MAX_DEPTH + 1)) return;
    const [system, ...parts] = path.split('/');
    if (system !== id || !parts.length || parts.length > MAX_DEPTH || !parts.every(validId)) return;
    let prefix = id;
    const keys: string[] = [];
    for (const part of parts) {
      prefix += '/' + part;
      keys.push(prefix);
    }
    return read(keys, allow);
  }

  return Object.freeze({ spine: (allow: SystemTopologyAccess) => read([], allow), drill });
}
