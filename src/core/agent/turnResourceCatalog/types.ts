import type { MemoryIdentity } from '../../../memory/identity/types.js';

/** Host-owned, display-safe metadata. Catalog entries grant no tool access. */
export interface TurnResource {
  readonly kind: string;
  readonly ref: string;
  readonly label?: string;
}

export interface TurnCatalogContext {
  readonly runId: string;
  readonly turn: number;
  readonly identity: MemoryIdentity;
  readonly startedAt: number;
}

export interface TurnCatalogSnapshot {
  readonly ref: string;
  readonly generation: string;
  readonly asOf: number;
  readonly status: 'complete' | 'partial';
  readonly rows: readonly TurnResource[];
}

export interface TurnCatalogAddress extends TurnCatalogContext {
  readonly ref: string;
  readonly generation: string;
  readonly frameSha256: string;
}

/** Capture exactly once per newly admitted turn. Reopen addresses a host-held original snapshot. */
export interface TurnResourceCatalog {
  capture(
    ctx: TurnCatalogContext,
    limits: { readonly rows: number; readonly bytes: number; readonly retainForRecording: boolean },
    signal?: AbortSignal,
  ): Promise<TurnCatalogSnapshot | { readonly status: 'withheld' | 'unavailable' } | undefined>;
  reopen(
    address: TurnCatalogAddress,
    signal?: AbortSignal,
  ): Promise<(TurnCatalogSnapshot & { readonly origin: TurnCatalogContext }) | undefined>;
  canRecover(address: TurnCatalogAddress, identity: MemoryIdentity): boolean;
  canServe(
    address: TurnCatalogAddress,
    recipient: { readonly model: string; readonly operation: 'Converse' | 'ConverseStream' },
  ): boolean;
  /** Required for repeated cold continuation. Keep these bindings with the private snapshot. */
  readonly continuations?: {
    /** Verify the exact capture address belongs to this native leg. */
    owns(address: TurnCatalogAddress, legId: string): boolean;
    /** Atomically inherit the original binding from an authenticated predecessor. Refuse collisions. */
    bind(address: TurnCatalogAddress, previousLegId: string, nextLegId: string): boolean;
  };
  /** Require an authentic original capture with retainForRecording, plus the current reader grant. */
  canRead(address: TurnCatalogAddress, reader: MemoryIdentity): boolean;
}

export interface CatalogCapture {
  readonly status: 'complete' | 'partial' | 'unavailable' | 'withheld';
  readonly capturedAt: number;
  readonly address?: TurnCatalogAddress;
  readonly retained?: true;
}
