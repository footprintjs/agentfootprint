import { copyJson, ownData } from '../../lib/boundedJson.js';
import { sha256Hex } from '../../lib/sha256.js';
import type { MemoryEntry } from '../entry/index.js';
import { identityNamespace, type MemoryIdentity } from '../identity/index.js';
import { coverageInForce, retainedStateValue } from '../../redaction/runRedaction.js';

/** Flat host declarations attached to one completed episodic turn. */
export type EpisodicTurnFacts = Readonly<Record<string, string | number | boolean | null>>;

/** A synchronous source supplied by the host that configures the episodic memory. */
export type EpisodicTurnFactsSource = (turn: {
  readonly identity: Readonly<MemoryIdentity>;
  readonly turn: number;
}) => EpisodicTurnFacts | undefined;

/** The typed observation returned by an authorized read of an episodic entry. */
export type EpisodicTurnFactsRead =
  | { readonly status: 'available'; readonly facts: EpisodicTurnFacts }
  | { readonly status: 'none' }
  | { readonly status: 'unavailable' };

const CARRIER = 'agentfootprintEpisodicTurnFacts';
const FORMAT = 'agentfootprint/episodic-turn-facts';
const UNAVAILABLE = Object.freeze({ status: 'unavailable' } as const);
const NONE = Object.freeze({ status: 'none' } as const);

function copyFacts(value: unknown): EpisodicTurnFacts {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('Expected a flat episodic facts object.');
  }
  if (Reflect.ownKeys(value).length > 32) throw new TypeError('Too many episodic facts.');
  // At depth one only the scalar value of an own, enumerable field can fit.
  // An empty object or array at that depth also fits the byte walker, so
  // explicitly refuse nested objects before accepting the detached result.
  const facts = copyJson(value, 4096, true, 1) as EpisodicTurnFacts;
  for (const fact of Object.values(facts)) {
    if (fact !== null && typeof fact === 'object') throw new TypeError('Expected a scalar fact.');
  }
  return facts;
}

export function captureTurnFacts(
  scope: object,
  source: EpisodicTurnFactsSource,
  identity: MemoryIdentity,
  turn: number,
): EpisodicTurnFactsRead {
  try {
    if (coverageInForce(scope).state === 'unknown') return UNAVAILABLE;
    const value = source(Object.freeze({ identity: Object.freeze({ ...identity }), turn }));
    if (value === undefined) return NONE;
    const retained = retainedStateValue(scope, 'turnFacts', copyFacts(value));
    return Object.freeze({ status: 'available', facts: copyFacts(retained) });
  } catch {
    return UNAVAILABLE;
  }
}

export function turnFactsMetadata(
  entry: MemoryEntry,
  identity: MemoryIdentity,
  turn: number,
  observed: EpisodicTurnFactsRead,
): Record<string, unknown> {
  return {
    [CARRIER]: {
      format: FORMAT,
      version: 1,
      binding: entryBinding(entry.id, identity, turn),
      observed,
    },
  };
}

function entryBinding(id: string, identity: MemoryIdentity, turn: number): string {
  return sha256Hex(JSON.stringify([identityNamespace(identity), id, turn]));
}

function ownValue(value: unknown, key: string): unknown {
  if (value === null || typeof value !== 'object') return undefined;
  return Object.getOwnPropertyDescriptor(value, key)?.value;
}

function storedIdentity(value: unknown): MemoryIdentity | undefined {
  const conversationId = ownValue(value, 'conversationId');
  const tenant = ownValue(value, 'tenant');
  const principal = ownValue(value, 'principal');
  if (
    typeof conversationId !== 'string' ||
    (tenant !== undefined && typeof tenant !== 'string') ||
    (principal !== undefined && typeof principal !== 'string')
  )
    return undefined;
  return { conversationId, tenant, principal };
}

/** A known private envelope stays out of later recall even when its
 * version, binding or observation cannot be admitted for a typed read. */
function privateCarrierOf(entry: MemoryEntry): { metadata: object; carrier: object } | undefined {
  try {
    const metadata = ownValue(entry, 'metadata');
    const carrier = ownValue(metadata, CARRIER);
    if (
      typeof metadata !== 'object' ||
      metadata === null ||
      typeof carrier !== 'object' ||
      carrier === null ||
      Array.isArray(carrier) ||
      ownValue(carrier, 'format') !== FORMAT
    )
      return undefined;
    return { metadata, carrier };
  } catch {
    return undefined;
  }
}

function bindsEntry(entry: MemoryEntry, carrier: object): boolean {
  const source = ownValue(entry, 'source');
  const identity = storedIdentity(ownValue(source, 'identity'));
  const turn = ownValue(source, 'turn');
  const id = ownValue(entry, 'id');
  return (
    ownValue(carrier, 'version') === 1 &&
    identity !== undefined &&
    typeof id === 'string' &&
    typeof turn === 'number' &&
    Number.isSafeInteger(turn) &&
    ownValue(carrier, 'binding') === entryBinding(id, identity, turn)
  );
}

/**
 * Read the host facts from an entry obtained using the caller's authorized
 * store and identity. Legacy, wrong-entry and unavailable observations
 * return `unavailable`. A recorded `none` is an explicit no-contribution.
 * This reader does not query the store or grant access to another namespace.
 */
export function readEpisodicTurnFacts(entry: MemoryEntry): EpisodicTurnFactsRead {
  try {
    const stored = privateCarrierOf(entry);
    if (stored === undefined || !bindsEntry(entry, stored.carrier)) return UNAVAILABLE;
    const observed = ownData(ownValue(stored.carrier, 'observed'), ['status', 'facts']);
    if (observed.status === 'available')
      return Object.freeze({ status: 'available', facts: copyFacts(observed.facts) });
    return observed.status === 'none' && !('facts' in observed) ? NONE : UNAVAILABLE;
  } catch {
    return UNAVAILABLE;
  }
}

/** Keep the host-only metadata out of the next run's recorded memory inputs. */
export function withoutTurnFacts<T>(entry: MemoryEntry<T>): MemoryEntry<T> {
  const stored = privateCarrierOf(entry);
  if (stored === undefined) return entry;
  const fields = Object.getOwnPropertyDescriptors(stored.metadata);
  delete fields[CARRIER];
  const ordinary = { ...entry, metadata: undefined };
  if (Reflect.ownKeys(fields).length > 0)
    return { ...ordinary, metadata: Object.defineProperties({}, fields) };
  delete ordinary.metadata;
  return ordinary;
}
