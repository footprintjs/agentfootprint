import type { FlowChart } from 'footprintjs';
import type { RunnerOutcomePayload } from '../../events/types.js';
import { adoptMemberRedaction } from '../../redaction/declared.js';

type Model = NonNullable<RunnerOutcomePayload['models']>[number];
interface GraphSetup {
  readonly edges: readonly { readonly from: string; readonly to: string }[];
  readonly nodes: readonly { readonly id: string }[];
}
interface Declaration {
  readonly agent?: true;
  readonly model?: () => Omit<Model, 'at'>;
  /** A direct model call after the mounted children, such as parallel synthesis. */
  readonly synthesis?: { at: string; read: () => Omit<Model, 'at'> };
  /** The only mount whose text is returned unchanged by a composition. */
  readonly terminal?: string;
  readonly graph?: GraphSetup;
  readonly custom?: boolean;
  readonly version?: string;
}

const declarations = new WeakMap<object, Declaration>();
const owners = new WeakMap<object, object>();

export function declareSetup(owner: object, setup: Declaration): void {
  declarations.set(owner, setup);
}

type Step = FlowChart['buildTimeStructure'];

/** Follow real mounts. A repeated mount counts twice, a loop reference never
 * executes an extra model at build time. */
function mounted(root: Step, checkPolicy: boolean) {
  const members: { member: object; path: string[] }[] = [];
  // Each mounted chart has a separate set of visited steps. Two mounts can
  // share the same blueprint. Only recursion into a current ancestor is a loop.
  const pending = [{ step: root, path: [] as string[], seen: new Set<object>(), roots: [root] }];
  while (pending.length) {
    const item = pending.pop();
    if (!item) break;
    const { step, path, seen, roots } = item;
    if (!step || seen.has(step)) continue;
    seen.add(step);
    if (step.next) pending.push({ ...item, step: step.next });
    if (step.children)
      pending.push(
        ...step.children
          .slice()
          .reverse()
          .map((step) => ({ ...item, step })),
      );
    if (checkPolicy && step.isLazy && !step.subflowStructure) {
      throw new TypeError(
        'Cannot determine the redaction policy of a lazy mount. Mount a built chart before using flowchartAsMemory or flowchartAsRunner.',
      );
    }
    const child = step.subflowStructure;
    if (!child) continue;
    const member = owners.get(child);
    const mount = [...path, step.subflowId ?? step.id];
    if (member) members.push({ member, path: mount });
    else if (!roots.includes(child))
      pending.push({ step: child, path: mount, seen: new Set(), roots: [...roots, child] });
  }
  return members;
}

interface Setup {
  readonly terminal?: readonly string[];
  readonly models: readonly { path: readonly string[]; read: NonNullable<Declaration['model']> }[];
  readonly graphs: readonly GraphSetup[];
}
const setups = new WeakMap<object, () => Setup>();

/** No controller functions, policies or provider objects enter the record. */
export function bindSetup(owner: object, spec: FlowChart) {
  const root = spec.buildTimeStructure;
  const current = declarations.get(owner);
  const checked = current?.custom ? mounted(root, true) : undefined;
  if (checked?.length) adoptMemberRedaction(owner, [owner, ...checked.map(({ member }) => member)]);
  const graph = current?.graph && {
    nodes: current.graph.nodes.map(({ id }) => ({ id })),
    edges: current.graph.edges.map(({ from, to }) => ({ from, to })),
  };
  const terminal = graph?.nodes.filter(({ id }) => !graph.edges.some((edge) => edge.from === id));
  const finalNode = terminal?.length === 1 ? terminal[0].id : undefined;
  // Ordinary builders attach the native topology by reference. Walk it only
  // when an observer actually requests evidence, and at most once per runner.
  let resolved: Setup | undefined;
  function resolve(): Setup {
    if (resolved) return resolved;
    const models: Setup['models'][number][] = current?.model
      ? [{ path: [], read: current.model }]
      : [];
    let finalAgent: readonly string[] | undefined = current?.agent ? [] : undefined;
    const graphs: GraphSetup[] = graph ? [graph] : [];
    for (const { member, path } of checked ?? mounted(root, false)) {
      const child = setups.get(member)?.();
      if (!child) continue;
      for (const model of child.models)
        models.push({ path: [...path, ...model.path], read: model.read });
      if (path.length === 1 && path[0] === (current?.terminal ?? finalNode) && child.terminal)
        finalAgent = [...path, ...child.terminal];
      graphs.push(...child.graphs);
    }
    if (current?.synthesis)
      models.push({ path: [current.synthesis.at], read: current.synthesis.read });
    return (resolved = { models, graphs, terminal: finalAgent });
  }
  setups.set(owner, resolve);
  owners.set(root, owner);
  return {
    agent: current?.agent,
    resolve,
    version: current?.version,
    graph: !!graph,
    finalNode,
  };
}
