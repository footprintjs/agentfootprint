import type { HostReply } from '../hostReply.js';
import type { PausedRun, SessionLifecycle } from '../types.js';

export interface DurableApprovalAuthority {
  readonly sessionId: string;
  /** Identity verified by the standing host. */
  readonly userId: string;
  readonly phase: 'claim' | 'dispatch' | 'serve';
}

export interface DurableApprovalReceipt {
  readonly effectKey: string;
  /** Stable identity issued by the effect service for the applied operation. */
  readonly receiptId: string;
  readonly data?: unknown;
}

/** One host-owned effect definition. Change its revision when its meaning changes. */
export interface DurableApprovalEffect {
  readonly revision: string;
  readonly dispatch: (effectKey: string) => Promise<DurableApprovalReceipt>;
  /** Only a positive, authoritative receipt qualifies recovery. */
  readonly lookup: (effectKey: string) => Promise<DurableApprovalReceipt | undefined>;
  /** Return only the value authorized for the tool and its downstream readers. */
  readonly project: (receipt: DurableApprovalReceipt) => string;
}

export interface SqliteApprovalSessionsOptions {
  /** Dedicated file on one machine. A legacy sqliteSessions file is refused. */
  readonly file: string;
  /** Private host reader. Both checks must confirm the exact saved scope at use time. */
  readonly history?: import('./history.js').ApprovalHistoryPolicy;
  readonly authorize: (request: DurableApprovalAuthority) => boolean | Promise<boolean>;
  readonly effect: DurableApprovalEffect;
}

export interface SqliteApprovalSessions extends SessionLifecycle {
  /** Called from the registered child at its single effect point. */
  runEffect(): Promise<string>;
  /** Pass the authenticated identity and the exact, independently selected recording. */
  readApproval?(
    address: import('./history.js').ApprovalAddress,
  ): Promise<import('./history.js').ApprovalProjection | undefined>;
  /** After the host has stopped the old worker, permit receipt-only recovery. */
  prepareRecovery(sessionId: string, requestId: string): boolean;
  close(): void;
}

export interface ApprovalDecision {
  readonly requestId: string;
  readonly answer: { readonly approved: boolean };
}

export interface ApprovalBinding {
  readonly requestId: string;
  readonly occurrence: string;
  readonly childGate: string;
  readonly checkpoint: string;
  readonly revision: number;
}

export interface DurableApprovalPort {
  bind?(invocation: import('../../core/runnerLive.js').HostedInvocation): void;
  finalize?(completed: import('../../core/runnerLive.js').HostedTurn): Promise<void>;
  closed(sessionId: string): boolean;
  answer<T>(
    sessionId: string,
    userId: string,
    paused: PausedRun,
    input: unknown,
    signal: AbortSignal | undefined,
    prepare: () => Promise<T>,
    continueAnswer: (decision: ApprovalDecision, prepared: T) => Promise<void>,
  ): Promise<void>;
  receiptReplyRefusal(): Promise<string | undefined>;
}

export interface SessionRow {
  readonly history: string | null;
  readonly sessionId: string;
  readonly envelope: string;
  readonly owner: string | null;
  readonly gate: string | null;
  readonly protected: number;
  readonly generation: number;
  readonly phase: 'waiting' | 'claimed' | 'sent' | 'accepted' | 'recoverable' | 'done';
  readonly answer: number | null;
  readonly effectKey: string | null;
  readonly effectRevision: string | null;
  readonly receiptId: string | null;
}

export interface ApprovalClaim {
  readonly sessionId: string;
  readonly userId: string;
  readonly generation: number;
  readonly gate: string;
  readonly effectKey: string;
  readonly recovery: boolean;
  readonly receiptId: string | null;
  readonly approved: boolean;
  readonly signal?: AbortSignal;
}

export function terminalReply(reply: HostReply): HostReply {
  return {
    complete: (output) => reply.complete(output),
    fail: (error) => reply.fail(error),
    ...(reply.awaiting && { awaiting: (pending) => reply.awaiting?.(pending) }),
  };
}
