import type { MemoryDefinition } from '../define.types.js';
import type { MemoryIdentity } from '../identity/index.js';
import type { MemoryStore } from '../store/index.js';
import { resolveTurnNumber } from '../turn/index.js';
import { isFlowchartMemory } from './definition.js';

// Kept outside every conversation and corpus list so indexing and window
// selection never pick up a counter. Tenant and principal stay unchanged.
const PREFIX = '__agentfootprint_flowchart_turn_v1__:';
const MARKER = 'last-write';

function markerIdentity(identity: MemoryIdentity): MemoryIdentity {
  if (identity.conversationId.startsWith(PREFIX)) {
    throw new TypeError('Reserved flowchart memory turn namespace.');
  }
  const { tenant, principal, conversationId } = identity;
  return {
    ...(tenant !== undefined && { tenant }),
    ...(principal !== undefined && { principal }),
    conversationId: PREFIX + conversationId,
  };
}

/** A single conversation clock per backing store, even for several writers. */
export function turnStores(memories: readonly MemoryDefinition[]): MemoryStore[] {
  const stores = new Set<MemoryStore>();
  for (const memory of memories) {
    if (!isFlowchartMemory(memory) || !memory.write || !memory.store) continue;
    if (memory.corpus?.conversationId.startsWith(PREFIX)) {
      throw new TypeError('Reserved flowchart memory turn namespace.');
    }
    stores.add(memory.store);
  }
  return [...stores];
}

interface Turn {
  readonly runIdentity: MemoryIdentity;
  turnNumber: number;
}

export async function readTurns(stores: readonly MemoryStore[], state: Turn): Promise<void> {
  state.turnNumber = await resolveTurnNumber({
    stores,
    identity: markerIdentity(state.runIdentity),
    hostTurn: state.turnNumber,
  });
}

/** Only called after the writes completed. A competing writer cannot roll the clock back. */
export async function commitTurn(stores: readonly MemoryStore[], state: Turn): Promise<void> {
  const identity = markerIdentity(state.runIdentity);
  const turn = state.turnNumber;
  for (const store of stores) {
    const previous = await store.get(identity, MARKER);
    if (previous && (previous.source?.turn === undefined || previous.source.turn >= turn)) {
      throw new Error('Flowchart memory turn is stale or its stored marker is invalid.');
    }
    const version = previous?.version ?? 0;
    const now = Date.now();
    const result = await store.putIfVersion(
      identity,
      {
        id: MARKER,
        value: null,
        version: version + 1,
        createdAt: previous?.createdAt ?? now,
        updatedAt: now,
        lastAccessedAt: now,
        accessCount: 0,
        source: { turn },
      },
      version,
    );
    if (!result.applied) throw new Error('A concurrent flowchart memory write changed the turn.');
  }
}
