import type { FlowChart, TypedScope } from 'footprintjs';
import { refuseAsRole } from '../asRoleRefusal.js';
import { brandPipeline } from '../define.js';
import {
  isMemoryTiming,
  MEMORY_TIMING,
  MEMORY_TYPES,
  type MemoryDefinition,
} from '../define.types.js';
import { refuseMemoryRedact } from '../redactRefusal.js';
import type { MemoryState } from '../stages/types.js';

const ownChart = Symbol.for('agentfootprint.memory.flowchart');

export function isFlowchartMemory(memory: MemoryDefinition): boolean {
  return Object.hasOwn(memory, ownChart);
}

export interface FlowchartMemoryOptions<
  Read extends MemoryState = MemoryState,
  Write extends MemoryState = MemoryState,
> extends Pick<MemoryDefinition, 'id' | 'description' | 'flavor' | 'corpus' | 'store'> {
  readonly timing?: MemoryDefinition['timing'];
  /** Name of this rule version, recorded as memories[].retrieval. */
  readonly name: string;
  /** Set formatted on every path, including [] for an intentional empty result. */
  readonly read: FlowChart<unknown, TypedScope<Read>>;
  /** An independent chart. Its newMessages contains the accepted turn. */
  readonly write?: FlowChart<unknown, TypedScope<Write>>;
}

function checkChart(chart: unknown, field: string, site: string): void {
  if (!chart || typeof chart !== 'object' || !('root' in chart) || !chart.root) {
    throw new TypeError(`${site}: ${field} must be a built footprintjs flowchart.`);
  }
}

/** Mount caller-built charts using the same memory wiring and recording as defineMemory. */
export function flowchartAsMemory<
  Read extends MemoryState,
  Write extends MemoryState = MemoryState,
>(options: FlowchartMemoryOptions<Read, Write>): MemoryDefinition {
  if (typeof options?.id !== 'string' || !options.id.trim()) {
    throw new TypeError('flowchartAsMemory: id must be nonblank text.');
  }
  const { id, name, read, write, timing, flavor, description, corpus, store } = options;
  const site = `flowchartAsMemory('${id}')`;
  if (typeof name !== 'string' || !name.trim()) {
    throw new TypeError(`${site}: name must be nonblank text.`);
  }
  refuseAsRole(options, site);
  refuseMemoryRedact(options, site);
  checkChart(read, 'read', site);
  if (write !== undefined) checkChart(write, 'write', site);
  if (
    store !== undefined &&
    (!store ||
      typeof store.list !== 'function' ||
      (write !== undefined &&
        (typeof store.get !== 'function' || typeof store.putIfVersion !== 'function')))
  ) {
    throw new TypeError(`${site}: expected a MemoryStore with turn tracking support.`);
  }
  if (timing !== undefined && !isMemoryTiming(timing)) {
    throw new TypeError(`${site}: timing must be turn-start or every-iteration.`);
  }
  if (flavor !== undefined && flavor !== 'memory' && flavor !== 'rag') {
    throw new TypeError(`${site}: flavor must be memory or rag.`);
  }
  return Object.freeze({
    [ownChart]: true,
    id,
    type: MEMORY_TYPES.SEMANTIC,
    retrieval: name,
    read: brandPipeline(read),
    ...(write !== undefined && { write: brandPipeline(write) }),
    timing: timing ?? MEMORY_TIMING.TURN_START,
    flavor: flavor ?? (write === undefined && store === undefined ? 'rag' : 'memory'),
    ...(description !== undefined && { description }),
    ...(corpus !== undefined && { corpus }),
    ...(store !== undefined && { store }),
  });
}
