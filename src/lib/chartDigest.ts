import { savedChartDigest } from 'foottrace/cause';

export const DIGEST_OF = 'agentfootprint.chart-structure.v1';

/** Use the same Foottrace binding on a live blueprint and its saved JSON form.
 * Keep only structural properties. Descriptions and a step's captured values
 * can contain user prose and are not step identity. */
export async function chartDigest(
  structure: unknown,
  graphs: readonly unknown[] = [],
): Promise<string> {
  const steps = project(structure);
  return savedChartDigest(graphs.length ? { steps, graphs } : steps);
}

const keys = [
  'id',
  'name',
  'type',
  'branchIds',
  'loopTarget',
  'loopTo',
  'subflowId',
  'isLazy',
  'isLoopReference',
  'isPausable',
  'isParallelForEach',
  'isStreaming',
  'streamId',
] as const;

function project(root: unknown): unknown {
  let left = 10000;
  function visit(value: unknown, depth: number): unknown {
    if (!value || typeof value !== 'object' || --left < 0 || depth > 256)
      throw new TypeError('Missing or unbounded chart structure');
    const result: Record<string, unknown> = {};
    for (const key of keys) {
      const field = Object.getOwnPropertyDescriptor(value, key)?.value;
      if (field !== undefined) result[key] = field;
    }
    if (typeof result.id !== 'string' || typeof result.type !== 'string')
      throw new TypeError('Missing chart step identity');
    for (const key of ['next', 'subflowStructure'] as const) {
      const child = Object.getOwnPropertyDescriptor(value, key)?.value;
      if (child != null) result[key] = visit(child, depth + 1);
    }
    const children = Object.getOwnPropertyDescriptor(value, 'children')?.value;
    if (Array.isArray(children)) result.children = children.map((child) => visit(child, depth + 1));
    return result;
  }
  return visit(root, 0);
}
