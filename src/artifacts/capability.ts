/**
 * artifacts/capability — `ctx.artifacts`, the scope-bound door a tool gets.
 *
 * Shaped exactly like `ctx.credentials`:
 *   • ALWAYS present — with no store attached every method is a teaching
 *     refusal naming how to attach one, so a tool can never silently
 *     optional-chain past a store that is not there;
 *   • fail-closed — the refusal throws; `ctx.hasArtifacts` is the fact to
 *     branch on for an intentional degraded mode;
 *   • scope composed by the FRAMEWORK from the run's identity/session — the
 *     capability closes over it, so a tool cannot name, widen or replace the
 *     scope it resolves under. The five verbs here take no scope argument on
 *     purpose: that argument was already answered by whoever built the
 *     context.
 *
 * Every hop lands on the record AS IT HAPPENS: this module reports facts to a
 * neutral sink (a plain callback), and the tool-dispatch layer adapts that
 * sink onto the typed event channel. Neutral so this folder never imports the
 * event system or the agent — core wires artifacts, never the reverse.
 */

import {
  bindPointerSession,
  copyPointer,
  snapshotPointerMeta,
  matchesPointerMint,
  type RegisterPointerCleanup,
} from './pointers.js';
import { isPointerRef } from './naming.js';
import {
  ArtifactIntegrityError,
  InvalidArtifactError,
  UnknownParentRefError,
  type ArtifactListOptions,
  type ArtifactListResult,
  type ArtifactMeta,
  type ArtifactOrigin,
  type ArtifactRecord,
  type ArtifactRef,
  type ArtifactScope,
  type ArtifactStore,
  type PutArtifactInput,
  type SweptArtifact,
} from './types.js';

/** A tool's `put` — everything the caller owns EXCEPT `origin`, which the
 *  framework stamps from the run's own facts (never invented, never spoofed). */
export type ToolArtifactPutInput = Omit<PutArtifactInput, 'origin'> & {
  readonly bindToToolSession?: boolean;
};

/**
 * The capability on `ctx.artifacts` — the store's five verbs with the scope
 * already answered.
 */
export interface ToolArtifacts {
  /** Store a payload under this run's scope; returns the claim ticket. */
  put(input: ToolArtifactPutInput): Promise<ArtifactMeta>;
  /** The ticket without the payload. `null` for missing-or-expired. */
  head(ref: ArtifactRef): Promise<ArtifactMeta | null>;
  /** Ticket + payload. `null` for missing-or-expired; a digest mismatch throws. */
  get(ref: ArtifactRef): Promise<ArtifactRecord | null>;
  /** Remove one artifact this scope holds. */
  delete(ref: ArtifactRef): Promise<void>;
  /** Page through this scope's tickets, newest first. */
  list(options?: ArtifactListOptions): Promise<ArtifactListResult>;
}

// ─── The facts this door reports ─────────────────────────────────────

/** Which door a refusal happened at — the five verbs, plus `'dispatch'`:
 *  the framework's own resolution of a tool's declared `wants` (and the
 *  `present` tool's argument checks) BEFORE execute. Not a sixth store verb
 *  — a dispatch refusal is the tool-calls stage declining to run a tool
 *  whose declared data could not be delivered. */
export type ArtifactOp = 'put' | 'head' | 'get' | 'delete' | 'list' | 'dispatch';

/** Why a verb refused (or answered "no data" on the record). */
export type ArtifactRefusalReason =
  | 'no-store'
  | 'missing-or-expired'
  | 'unknown-parent'
  | 'digest-mismatch'
  | 'invalid-input'
  /** A `wants` ref resolved, but to the wrong kind — the wrong parcel for
   *  this ticket window (dispatch resolution only). */
  | 'kind-mismatch'
  | 'pointer-stale'
  | 'pointer-unknown';

/** One thing that happened at this door — meta only, never payloads. */
export type ArtifactEventFact =
  | { readonly type: 'minted'; readonly meta: ArtifactMeta }
  | {
      readonly type: 'resolved';
      readonly ref: ArtifactRef;
      readonly via: 'head' | 'get';
      readonly kind: string;
      readonly bytes: number;
    }
  | { readonly type: 'expired'; readonly swept: SweptArtifact }
  | {
      readonly type: 'refused';
      readonly op: ArtifactOp;
      readonly reason: ArtifactRefusalReason;
      readonly ref?: ArtifactRef;
      readonly detail?: string;
    };

/** Where facts go. The dispatch layer adapts this onto the typed events. */
export type ArtifactEventSink = (fact: ArtifactEventFact) => void;

/** What `bindArtifacts` needs beyond the store and the scope. */
export interface BindArtifactsOptions {
  /** Register owner-scoped cleanup before exposing a newly minted session pointer. */
  readonly registerPointerCleanup?: RegisterPointerCleanup;
  /** Stamped onto every mint — the run's own facts, absent when unknown. A
   *  caller-supplied `origin` is dropped either way: with none here, a mint
   *  carries no origin at all. */
  readonly origin?: ArtifactOrigin;
  /** Fact sink. Absent = silent binding (raw store semantics, no record). */
  readonly onEvent?: ArtifactEventSink;
}

/**
 * Bind a store to one run's scope — the framework's move, made where the
 * scope is known and a tool cannot reach.
 */
export function bindArtifacts(
  store: ArtifactStore,
  scope: ArtifactScope,
  options: BindArtifactsOptions = {},
): ToolArtifacts {
  const { origin, onEvent } = options;
  const report = (fact: ArtifactEventFact): void => {
    onEvent?.(fact);
  };

  return {
    async put(input: ToolArtifactPutInput): Promise<ArtifactMeta> {
      try {
        // `origin` is the framework's field on EVERY path: whatever a caller
        // managed to put there (it is not on the type, but a JavaScript caller
        // can still try) is dropped, and the binding stamps its own facts — or
        // nothing, when it has none to stamp. Keeping a caller's origin
        // whenever the binding had none would let an artifact join any run it
        // named, another person's included.
        const {
          origin: _callersOrigin,
          bindToToolSession,
          ...owned
        } = input as PutArtifactInput & ToolArtifactPutInput;
        if (owned.pointer !== undefined && !store.supportsPointers)
          throw new InvalidArtifactError('This store cannot preserve pointer tickets.');
        if (owned.pointer?.sessionGeneration !== undefined)
          throw new InvalidArtifactError('The tool session owns the generation.');
        if (bindToToolSession && !owned.pointer)
          throw new InvalidArtifactError('Session binding requires a pointer.');
        const descriptor = owned.pointer && copyPointer(owned.pointer);
        const session = bindToToolSession
          ? bindPointerSession(store, scope, options.registerPointerCleanup)
          : undefined;
        void _callersOrigin;
        const result = await store
          .put(scope, {
            ...owned,
            ...(origin !== undefined ? { origin } : {}),
            ...(descriptor && {
              pointer: Object.freeze({
                ...descriptor,
                ...(session && { sessionGeneration: session.generation }),
              }),
            }),
          })
          .catch((err) => {
            session?.forget();
            throw err;
          });
        const meta = snapshotPointerMeta(result.meta);
        if (!descriptor) {
          for (const swept of result.swept) report({ type: 'expired', swept });
          report({ type: 'minted', meta });
          return meta;
        }
        const matches = (row: ArtifactMeta) =>
          matchesPointerMint(meta.ref, row, descriptor, session?.generation);
        if (!(await matches(meta))) {
          session?.forget();
          // The per-mint generation distinguishes this write from an older
          // unbound ticket for the same resource in the same scope.
          const row = session && isPointerRef(meta.ref) ? await store.head(scope, meta.ref) : null;
          if (row && (await matches(snapshotPointerMeta(row)))) await store.delete(scope, meta.ref);
          throw new InvalidArtifactError('The store failed to preserve the pointer ticket.');
        }
        session?.attach(meta.ref);
        try {
          for (const swept of result.swept) report({ type: 'expired', swept });
          session?.assertCurrent();
          report({ type: 'minted', meta });
          session?.assertCurrent();
          return meta;
        } catch (err) {
          // An unbound receipt cannot authorize deletion on a failed handoff.
          await session?.discard();
          throw err;
        }
      } catch (err) {
        if (err instanceof UnknownParentRefError) {
          report({ type: 'refused', op: 'put', reason: 'unknown-parent', detail: err.message });
        } else if (err instanceof InvalidArtifactError) {
          report({ type: 'refused', op: 'put', reason: 'invalid-input', detail: err.message });
        }
        throw err;
      }
    },

    async head(ref: ArtifactRef): Promise<ArtifactMeta | null> {
      const meta = await store.head(scope, ref);
      if (meta === null) {
        report({ type: 'refused', op: 'head', reason: 'missing-or-expired', ref });
        return null;
      }
      report({ type: 'resolved', ref: meta.ref, via: 'head', kind: meta.kind, bytes: meta.bytes });
      return meta;
    },

    async get(ref: ArtifactRef): Promise<ArtifactRecord | null> {
      let record: ArtifactRecord | null;
      try {
        record = await store.get(scope, ref);
      } catch (err) {
        if (err instanceof ArtifactIntegrityError) {
          report({
            type: 'refused',
            op: 'get',
            reason: 'digest-mismatch',
            ref,
            detail: err.message,
          });
        }
        throw err;
      }
      if (record === null) {
        report({ type: 'refused', op: 'get', reason: 'missing-or-expired', ref });
        return null;
      }
      report({
        type: 'resolved',
        ref: record.meta.ref,
        via: 'get',
        kind: record.meta.kind,
        bytes: record.meta.bytes,
      });
      return record;
    },

    delete(ref: ArtifactRef): Promise<void> {
      return store.delete(scope, ref);
    },

    list(options?: ArtifactListOptions): Promise<ArtifactListResult> {
      return store.list(scope, options);
    },
  };
}

/**
 * The fail-closed capability used when NO store is attached. Every verb
 * throws the same teaching refusal — loud, named, and on the record — so
 * `ctx.artifacts` is never `undefined` and a missing store can never read as
 * an empty one. Branch on `ctx.hasArtifacts` for an intentional no-store
 * mode. (The `unconfiguredCredentialProvider` law, verb for verb.)
 */
export function unconfiguredArtifacts(onEvent?: ArtifactEventSink): ToolArtifacts {
  const refuse = (op: ArtifactOp, ref?: ArtifactRef): Promise<never> => {
    onEvent?.({ type: 'refused', op, reason: 'no-store', ...(ref !== undefined && { ref }) });
    return Promise.reject(
      new Error(
        `No artifact store is attached, but this tool called ctx.artifacts.${op}(...). ` +
          `Pass \`artifacts\` to Agent.create({ ..., artifacts }) — inMemoryArtifacts() for ` +
          `an in-process store, fileArtifacts({ directory }) or sqliteArtifacts({ file }) for ` +
          `one that survives a restart. A tool that intentionally supports running without a ` +
          `store should branch on \`ctx.hasArtifacts\` instead of catching this.`,
      ),
    );
  };
  return {
    put: () => refuse('put'),
    head: (ref) => refuse('head', ref),
    get: (ref) => refuse('get', ref),
    delete: (ref) => refuse('delete', ref),
    list: () => refuse('list'),
  };
}
