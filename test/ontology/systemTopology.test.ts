import { describe, expect, it, vi } from 'vitest';
import {
  defineSystemTopology,
  type SystemTopologyAccess,
  type SystemTopologyLevel,
} from '../../src/doors/ontology.js';

const all: SystemTopologyAccess = () => true;
const pair = {
  nodes: [
    { id: 'api', label: 'API' },
    { id: 'queue', label: 'Job queue' },
  ],
  edges: [{ id: 'jobs', from: 'api', to: 'queue', label: 'Submits' }],
};
function fixture() {
  const queue = vi.fn(() => ({
    nodes: [{ id: 'retry', label: 'Retry queue' }],
  }));
  const orders = vi.fn(() => ({
    ...pair,
    nodes: [pair.nodes[0], { ...pair.nodes[1], children: queue }],
  }));
  const shipping = vi.fn(() => pair);
  const map = defineSystemTopology({
    id: 'shop',
    nodes: [
      { id: 'orders', label: 'Orders', children: orders },
      { id: 'shipping', label: 'Shipping', children: shipping },
    ],
    edges: [{ id: 'dispatch', from: 'orders', to: 'shipping', label: 'Requests' }],
  });
  return { map, orders, shipping, queue };
}

describe('system topology projections', () => {
  it('gives the UI and model one ordered design without executing a single detail factory', () => {
    const { map, orders, shipping } = fixture();
    const { model, ...view } = map.spine(all)!;
    expect(view.kind).toBe('design');
    expect(view.caveat).toMatch(/measurements/);
    expect(view.nodes.map((n) => n.id)).toEqual(['shop/orders', 'shop/shipping']);
    expect(view.edges).toEqual([
      { id: 'shop/dispatch', from: 'shop/orders', to: 'shop/shipping', label: 'Requests' },
    ]);
    expect(JSON.parse(model)).toEqual(view);
    expect(model).toEqual(map.spine(all)?.model);
    expect(model).not.toContain('queue');
    expect(orders).not.toHaveBeenCalled();
    expect(shipping).not.toHaveBeenCalled();
  });

  it('resolves just the requested path and keeps repeated local IDs and edges in their own parent', () => {
    const { map, orders, shipping, queue } = fixture();
    const ordersId = map.spine(all)!.nodes[0].id;
    const detail = map.drill(ordersId, all)!;
    expect(detail.id).toBe(ordersId);
    expect(detail.edges[0]).toEqual({
      id: 'shop/orders/jobs',
      from: 'shop/orders/api',
      to: 'shop/orders/queue',
      label: 'Submits',
    });
    expect(orders).toHaveBeenCalledTimes(1);
    expect(queue).not.toHaveBeenCalled();
    expect(map.drill(detail.nodes[1].id, all)?.nodes[0].id).toBe('shop/orders/queue/retry');
    expect(queue).toHaveBeenCalledTimes(1);
    expect(shipping).not.toHaveBeenCalled();
    expect(map.drill('shop/shipping', all)?.edges[0].to).toBe('shop/shipping/queue');
    expect(map.drill(ordersId, all)).toEqual(detail);
  });

  it('hides both the edge and its metadata if either endpoint or the edge is denied', () => {
    const { map } = fixture();
    for (const hidden of ['shop/orders', 'shop/shipping', 'shop/dispatch']) {
      const view = map.spine((_, id) => id !== hidden)!;
      expect(view.edges).toEqual([]);
      expect(view.model).not.toContain(hidden);
      expect(view.model).not.toContain('Requests');
      expect(view.nodes).toHaveLength(hidden === 'shop/dispatch' ? 2 : 1);
    }
    const child = map.drill('shop/orders', (_, id) => id !== 'shop/orders/queue')!;
    expect(child.edges).toEqual([]);
    expect(child.model).not.toContain('Job queue');
    expect(child.model).not.toContain('Submits');
  });

  it('rechecks access for the system, every ancestor and their children on repeat requests', () => {
    const { map, queue, orders } = fixture();
    const path = 'shop/orders/queue';
    expect(map.drill(path, all)).toBeDefined();
    queue.mockClear();
    orders.mockClear();
    for (const deny of [
      'system:shop',
      'node:shop/orders',
      'children:shop/orders',
      'node:' + path,
      'children:' + path,
    ]) {
      expect(map.drill(path, (kind, id) => kind + ':' + id !== deny)).toBeUndefined();
    }
    expect(queue).not.toHaveBeenCalled();
    expect(orders).not.toHaveBeenCalled();
    const visible = map.spine((kind) => kind !== 'children')!;
    expect(visible.nodes[0]).toEqual({ id: 'shop/orders', label: 'Orders' });
    expect(map.spine(() => false)).toBeUndefined();
    expect(map.spine((() => 'yes') as unknown as SystemTopologyAccess)).toBeUndefined();
  });

  it('rechecks ancestors before a deeper load and before disclosing a view', () => {
    let admitted = true;
    const next = vi.fn(() => pair);
    const map = defineSystemTopology({
      id: 'shop',
      nodes: [
        {
          id: 'orders',
          label: 'Orders',
          children() {
            admitted = false;
            return { nodes: [{ id: 'deeper', label: 'Nested', children: next }] };
          },
        },
      ],
    });
    const allow: SystemTopologyAccess = (_, id) => id !== 'shop/orders' || admitted;
    expect(map.drill('shop/orders', allow)).toBeUndefined();
    admitted = true;
    expect(map.drill('shop/orders/deeper', allow)).toBeUndefined();
    expect(next).not.toHaveBeenCalled();
  });

  it('declines absent, crossed, malformed and excess paths without loading unrelated levels', () => {
    const { map, orders, shipping } = fixture();
    for (const path of [
      'shop',
      'other/orders',
      'shop/missing',
      'shop/orders/',
      'shop/orders//queue',
      'shop/orders/../shipping',
      'shop/orders/' + 'a'.repeat(65),
      'shop/orders' + '/next'.repeat(6),
    ]) {
      expect(map.drill(path, all)).toBeUndefined();
    }
    expect(orders).not.toHaveBeenCalled();
    expect(shipping).not.toHaveBeenCalled();
    expect(map.drill('shop/orders/api', all)).toBeUndefined();
  });

  it('has a hard traversal bound even on a recursive definition', () => {
    const level: SystemTopologyLevel = {
      nodes: [{ id: 'next', label: 'Next', children: () => level }],
    };
    const map = defineSystemTopology({ id: 'shop', ...level });
    const last = map.drill('shop' + '/next'.repeat(6), all)!;
    expect(last.nodes[0].expandable).toBeUndefined();
    expect(map.drill(last.nodes[0].id, all)).toBeUndefined();
  });

  it('detaches the root declaration and emits frozen, data-only snapshots', () => {
    const node = { id: 'api', label: 'API', measured: 57 };
    const map = defineSystemTopology({ id: 'shop', nodes: [node] });
    node.label = 'Changed';
    const view = map.spine(all)!;
    expect(view.nodes).toEqual([{ id: 'shop/api', label: 'API' }]);
    expect([map, view, view.nodes, view.nodes[0], view.edges].every(Object.isFrozen)).toBe(true);
    expect(view.model).not.toContain('57');
  });

  it('permits each exact bound and preserves the original IDs and labels', () => {
    const id = 's'.repeat(64);
    const label = '商品'.repeat(64);
    const nodes = Array.from({ length: 32 }, (_, i) => ({ id: 'n' + i, label }));
    const edges = Array.from({ length: 64 }, (_, i) => ({
      id: 'e' + i,
      label,
      from: 'n0',
      to: 'n1',
    }));
    const map = defineSystemTopology({ id, nodes, edges });
    const view = map.spine(all)!;
    expect(view.nodes).toHaveLength(32);
    expect(view.edges).toHaveLength(64);
    expect(view.nodes.at(-1)).toEqual({ id: id + '/n31', label });
    expect(Object.isFrozen(view.edges[0])).toBe(true);
  });

  it('rejects invalid declarations on first use, with no partial detail', () => {
    const child = vi.fn(() => ({ ...pair, edges: [{ ...pair.edges[0], to: 'parent' }] }));
    const map = defineSystemTopology({
      id: 'shop',
      nodes: [{ id: 'orders', label: 'Orders', children: child }],
    });
    expect(map.spine(all)).toBeDefined();
    expect(child).not.toHaveBeenCalled();
    expect(() => map.drill('shop/orders', all)).toThrow(/endpoint/);
    for (const level of [
      { nodes: [pair.nodes[0], pair.nodes[0]] },
      { ...pair, edges: [pair.edges[0], pair.edges[0]] },
      { ...pair, edges: [{ ...pair.edges[0], id: 'api' }] },
      { nodes: [{ id: 'x/y', label: 'Nested' }] },
      { nodes: [{ id: 'x'.repeat(65), label: 'Long' }] },
      { nodes: [{ id: 'x', label: '   ' }] },
      { nodes: [{ id: 'x', label: 'one\ntwo' }] },
      { ...pair, edges: [{ ...pair.edges[0], label: 'a'.repeat(129) }] },
      { nodes: Array.from({ length: 33 }, (_, i) => ({ id: 'a' + i, label: 'Item' })) },
      { ...pair, edges: Array.from({ length: 65 }, (_, i) => ({ ...pair.edges[0], id: 'e' + i })) },
    ]) {
      expect(() => defineSystemTopology({ id: 'shop', ...level })).toThrow(TypeError);
    }
  });
});
