import type {
  ArtifactRecord,
  ArtifactRef,
  ArtifactScope,
  ArtifactStore,
} from '../../../artifacts/types.js';
import type { InnerOccurrenceAddress } from '../../../lib/innerOccurrence.js';
import type { CallOccurrenceKey } from '../../../lib/callOccurrence.js';
import type { PermissionChecker } from '../../../provider-contract/types.js';
import type { Tool } from '../../../tools/tools.js';

/**
 * Authority for one trusted host's inner artifact registry. Deployments own
 * both their existing checker and access at the store's real admission edge.
 */
export interface InnerArtifactHostAuthority {
  readonly checker: PermissionChecker;
  readonly parent: Tool;
  readonly inner: Tool;
  /**
   * Return the current token for this occurrence, scope and exact inner tool,
   * or undefined when the host cannot prove authority. Retire the token before
   * any relevant grant, identity, role or registration changes. A later grant
   * must use a fresh token.
   */
  readonly generation: (
    address: InnerOccurrenceAddress,
    scope: ArtifactScope,
    tool: Tool,
  ) => object | undefined;
  /**
   * Read only the supplied reference under this scope and occurrence. After
   * any preparation, call admitRead once immediately before issuing the actual
   * read. Treat a refusal from admitRead as a stop without store work.
   */
  readonly read: (
    scope: ArtifactScope,
    ref: ArtifactRef,
    address: InnerOccurrenceAddress,
    /** Called once by the trusted store at actual admission, immediately before issuing its read. */
    admitRead: () => void,
  ) => Promise<ArtifactRecord | null>;
}

export interface TrialParent {
  readonly runId: string;
  readonly callOccurrenceKey: CallOccurrenceKey;
  readonly host: InnerArtifactHostAuthority;
  readonly entered: () => number;
}

const hosts = new WeakMap<ArtifactStore, InnerArtifactHostAuthority>();
const parents = new WeakMap<object, TrialParent>();

/**
 * Enroll an artifact store once, before constructing its Agent. The Agent
 * must use this same store, checker and exact parent and inner registrations.
 * The composing tool opts in per call with `{ resolveWants: true }`.
 * Eligible calls start in the Agent's initial native tool dispatch.
 */
export function enrollInnerArtifactStore(
  store: ArtifactStore,
  authority: InnerArtifactHostAuthority,
): void {
  if (hosts.has(store)) throw new Error('This artifact store already has an inner-call authority.');
  const { checker, parent, inner, generation, read } = authority;
  hosts.set(
    store,
    Object.freeze({
      checker,
      parent,
      inner,
      generation: generation.bind(authority),
      read: read.bind(authority),
    }),
  );
}

export function trialHostFor(
  store: ArtifactStore | undefined,
): InnerArtifactHostAuthority | undefined {
  return store === undefined ? undefined : hosts.get(store);
}

export function bindTrialParent(call: object, parent: TrialParent): void {
  if (parents.has(call)) throw new Error('The native parent is already bound.');
  parents.set(call, parent);
}

export function trialParentOf(call: object | undefined): TrialParent | undefined {
  return call === undefined ? undefined : parents.get(call);
}
