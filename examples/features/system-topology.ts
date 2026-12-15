/** Load a single authorized section of a declared design with a native lazy branch. */
import assert from 'node:assert/strict';
import { flowChart, FlowChartExecutor } from 'footprintjs';
import { defineSystemTopology, type SystemTopologyAccess } from '../../src/doors/ontology.js';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'features/system-topology',
  title: 'Inspect one part of a system design',
  group: 'features',
  description:
    'Share one authorized topology with a diagram and a model. Resolve only the selected branch.',
  defaultInput: null,
  providerSlots: [],
  tags: ['feature', 'ontology', 'context'],
};

export async function run() {
  // #region design
  const loaded: string[] = [];
  const shop = defineSystemTopology({
    id: 'shop',
    nodes: [
      {
        id: 'orders',
        label: 'Orders',
        children: () => {
          loaded.push('orders');
          return {
            nodes: [
              { id: 'api', label: 'Order API' },
              { id: 'queue', label: 'Work queue' },
              { id: 'audit', label: 'Audit archive' },
            ],
            edges: [
              { id: 'enqueue', label: 'Submits', from: 'api', to: 'queue' },
              { id: 'record', label: 'Copies', from: 'api', to: 'audit' },
            ],
          };
        },
      },
      {
        id: 'shipping',
        label: 'Shipping',
        children: () => {
          loaded.push('shipping');
          return { nodes: [{ id: 'queue', label: 'Delivery queue' }] };
        },
      },
    ],
    edges: [{ id: 'dispatch', label: 'Requests', from: 'orders', to: 'shipping' }],
  });
  // In an app, read these grants from the current, verified recipient.
  const grants = new Set([
    'system:shop',
    'node:shop/orders',
    'node:shop/shipping',
    'edge:shop/dispatch',
    'children:shop/orders',
    'children:shop/shipping',
    'node:shop/orders/api',
    'node:shop/orders/queue',
    'edge:shop/orders/enqueue',
    'node:shop/shipping/queue',
  ]);
  const allow: SystemTopologyAccess = (kind, id) => grants.has(kind + ':' + id);
  const spine = shop.spine(allow);
  assert(spine);
  assert.deepEqual(loaded, []);
  // #endregion design

  // #region investigate
  const resolved: string[] = [];
  const shown: string[] = [];
  const router = flowChart<{ route: string }>(
    'Investigate',
    (scope) => {
      scope.route = scope.$getArgs<{ target: string }>().target;
    },
    'investigate',
  ).addDeciderFunction('Choose service', (scope) => scope.route, 'service');

  for (const service of ['orders', 'shipping']) {
    const node = spine.nodes.find((n) => n.id === 'shop/' + service && n.expandable);
    if (!node) continue;
    router.addLazySubFlowChartBranch(
      service,
      () => {
        resolved.push(service);
        return flowChart<{ design: string }>(
          'Inspect service',
          (scope) => {
            const detail = shop.drill(node.id, allow);
            if (!detail) throw new Error('Service detail unavailable');
            scope.design = detail.model;
            shown.push(detail.model);
          },
          'inspect',
        ).build();
      },
      node.label,
    );
  }
  const executor = new FlowChartExecutor(router.end().build());
  assert.deepEqual(resolved, []);
  await executor.run({ input: { target: 'orders' } });
  assert.deepEqual(resolved, ['orders']);
  assert.deepEqual(loaded, ['orders']);
  assert.equal(shown.length, 1);
  const detail = JSON.parse(shown[0]);
  assert.deepEqual(detail.edges, [
    {
      id: 'shop/orders/enqueue',
      label: 'Submits',
      from: 'shop/orders/api',
      to: 'shop/orders/queue',
    },
  ]);
  assert(!shown[0].includes('audit'));
  // #endregion investigate

  return { resolved, loaded, design: detail };
}

if (isCliEntry(import.meta.url))
  run()
    .then(printResult)
    .catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    });
