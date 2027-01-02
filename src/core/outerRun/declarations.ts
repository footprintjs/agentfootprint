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
  readonly custom?: true;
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
function mounted(root: Step) {
  const members: object[] = [];
  const pending = [root];
  const seen = new Set<object>();
  while (pending.length) {
    const step = pending.pop();
    if (!step || seen.has(step)) continue;
    seen.add(step);
    if (step.next) pending.push(step.next);
    if (step.children) pending.push(...step.children.slice().reverse());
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
const setups = new WeakMap<object, Setup>();

/** No controller functions, policies or provider objects enter the record. */
export function bindSetup(owner: object, spec: FlowChart) {
  const root = spec.buildTimeStructure;
  const current = declarations.get(owner);
  const members = mounted(root);
  if (current?.custom) {
    adoptMemberRedaction(owner, [owner, ...members]);
  }
  const graphs: GraphSetup[] = [];
  if (current?.graph)
    graphs.push({
      nodes: current.graph.nodes.map(({ id }) => ({ id })),
      edges: current.graph.edges.map(({ from, to }) => ({ from, to })),
    });
  const models = current?.model ? [current.model] : [];
  for (const member of members) {
    const setup = setups.get(member);
    if (setup) {
      models.push(...setup.models);
      graphs.push(...setup.graphs);
    }
  }
  setups.set(owner, { models, graphs });
  owners.set(root, owner);
  const graph = current?.graph ? graphs[0] : undefined;
  const terminal = graph?.nodes.filter(({ id }) => !graph.edges.some((edge) => edge.from === id));
  return {
    agent: current?.agent,
    models,
    graphs,
    version: current?.version,
    graph: !!graph,
    finalNode: terminal?.length === 1 ? terminal[0].id : undefined,
  };
}
