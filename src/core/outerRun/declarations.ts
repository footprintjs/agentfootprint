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
  readonly model?: () => Model;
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
  const members: object[] = [];
  const pending = [root];
  const seen = new Set<object>();
  while (pending.length) {
    const step = pending.pop();
    if (!step || seen.has(step)) continue;
    seen.add(step);
    if (step.next) pending.push(step.next);
    if (step.children) pending.push(...step.children.slice().reverse());
    if (checkPolicy && step.isLazy && !step.subflowStructure) {
      throw new TypeError(
        'Cannot determine the redaction policy of a lazy mount. Mount a built chart before using flowchartAsMemory or flowchartAsRunner.',
      );
    }
    const child = step.subflowStructure;
    if (!child) continue;
    const member = owners.get(child);
    if (member) members.push(member);
    else pending.push(child);
  }
  return members;
}

interface Setup {
  readonly models: readonly (() => Model)[];
  readonly graphs: readonly GraphSetup[];
}
const setups = new WeakMap<object, () => Setup>();

/** No controller functions, policies or provider objects enter the record. */
export function bindSetup(owner: object, spec: FlowChart) {
  const root = spec.buildTimeStructure;
  const current = declarations.get(owner);
  const checked = current?.custom ? mounted(root, true) : undefined;
  if (checked?.length) adoptMemberRedaction(owner, [owner, ...checked]);
  const graph = current?.graph && {
    nodes: current.graph.nodes.map(({ id }) => ({ id })),
    edges: current.graph.edges.map(({ from, to }) => ({ from, to })),
  };
  const terminal = graph?.nodes.filter(({ id }) => !graph.edges.some((edge) => edge.from === id));
  // Ordinary builders attach the native topology by reference. Walk it only
  // when an observer actually requests evidence, and at most once per runner.
  let resolved: Setup | undefined;
  function resolve(): Setup {
    if (resolved) return resolved;
    const models = current?.model ? [current.model] : [];
    const graphs: GraphSetup[] = graph ? [graph] : [];
    for (const member of checked ?? mounted(root, false)) {
      const child = setups.get(member)?.();
      if (!child) continue;
      models.push(...child.models);
      graphs.push(...child.graphs);
    }
    return (resolved = { models, graphs });
  }
  setups.set(owner, resolve);
  owners.set(root, owner);
  return {
    agent: current?.agent,
    resolve,
    version: current?.version,
    graph: !!graph,
    finalNode: terminal?.length === 1 ? terminal[0].id : undefined,
  };
}
