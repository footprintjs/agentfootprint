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

export interface TrialHostAuthority {
  readonly checker: PermissionChecker;
  readonly parent: Tool;
  readonly inner: Tool;
  readonly generation: (
    address: InnerOccurrenceAddress,
    scope: ArtifactScope,
    tool: Tool,
  ) => object | undefined;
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
  readonly host: TrialHostAuthority;
  readonly entered: () => number;
}

const hosts = new WeakMap<ArtifactStore, TrialHostAuthority>();
const parents = new WeakMap<object, TrialParent>();

/** Private fixture setup. Each host owns both checker decisions and actual store admission. */
export function qualifyInnerArtifactStore(store: ArtifactStore, authority: TrialHostAuthority) {
  if (hosts.has(store)) throw new Error('A trial store already has an authority.');
  hosts.set(store, authority);
}

export function trialHostFor(store: ArtifactStore | undefined): TrialHostAuthority | undefined {
  return store === undefined ? undefined : hosts.get(store);
}

export function bindTrialParent(call: object, parent: TrialParent): void {
  if (parents.has(call)) throw new Error('The native parent is already bound.');
  parents.set(call, parent);
}

export function trialParentOf(call: object | undefined): TrialParent | undefined {
  return call === undefined ? undefined : parents.get(call);
}
