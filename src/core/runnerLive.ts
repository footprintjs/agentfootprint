/**
 * runnerLive — a runner's LIVE taps, for the library's own mechanisms only.
 *
 * Pattern: a module-private registry (runner → taps), filled by `RunnerBase`
 *          as each runner is constructed.
 * Role:    the one way code OUTSIDE a runner's class reads the run as it
 *          really is, never as its records are served.
 *
 * Under a redaction policy (an agent's `redact`, `src/redaction/`) every record
 * of a run is served: the placeholder where the policy selected a value. Two
 * mechanisms outside the runner's class are not records — they hand the run's
 * result back to the person it is for, or keep what the next turn resumes from:
 *
 *   - `onRealEvent` — every event as its producer made it
 *     (`EventDispatcher · onRealEvent`): a hosted agent's streamed reply and
 *     spend ledger (`hosting/standingAgent/lanes/pool.ts`), `toSSE({ format: 'text' })`
 *     (`hosting/stream.ts`);
 *   - `liveState` — the run's committed root state, live: the conversation a
 *     host's session store resumes from (`hosting/durability.ts`);
 *   - `liveSnapshot` — the run's whole snapshot, live: what the context ledger
 *     counts usage from, whose gates decide what later runs are offered
 *     (`context-ledger/contextLedger.ts`).
 *
 * NO BARREL EXPORTS THIS FILE, and the runner classes carry no method for it:
 * a consumer cannot reach the real values through a runner, so nothing a
 * consumer wires up — an exporter, a recorder, a sink — can turn them into a
 * record. The registry is weak: a runner that is collected takes its taps along.
 */

import type { RuntimeSnapshot, FlowchartCheckpoint, RunView, CombinedRecorder } from 'footprintjs';
import type { RunnerPauseOutcome } from './pause.js';
import type { AgentInput } from './agent/types.js';
import type { AgentRunOptions } from './Agent.js';
import type { AgentRunCheckpoint } from './runCheckpoint.js';
import type { TurnMethod } from './agent/aroundTurn/guards.js';
import type { TurnEvidenceSource } from './agent/turnEvidence/types.js';
import type { ArtifactMeta, ArtifactScope } from '../artifacts/types.js';
import type { MemoryIdentity } from '../memory/identity/types.js';
import type { LLMMessage, PermissionRequest } from '../provider-contract/types.js';

import type { AgentfootprintEvent } from '../events/registry.js';
import type { Unsubscribe } from '../events/dispatcher.js';

/** Private occurrence ownership; never serialized into a checkpoint or exposed on Runner. */
export interface PauseOwnership {
  release(): void;
  abandon(): Promise<void>;
}

/** The native root mint and its filing scope, before the host checks its binding. */
export interface HostedRecording {
  /** Private whole-recording binding for a resumed durable approval only. */
  readonly approvalDigest?: string;
  readonly scope: ArtifactScope;
  readonly receipt: Pick<ArtifactMeta, 'ref' | 'bytes'>;
}

/** Captured from one invocation, with its receipt after the native finalizers. */
export interface HostedTurn {
  readonly output: unknown;
  readonly conversation: AgentRunCheckpoint | undefined;
  readonly ownership: PauseOwnership | undefined;
  readonly recording?: HostedRecording;
  readonly evidence?: TurnEvidenceSource;
}

/** The invocation a host admitted, independent of the runner's selected view. */
export type WithinChild = <T>(
  link: {
    requestId: string;
    childGate: string;
    revision: number;
    occurrence: string;
    stage: string;
  },
  invoke: () => Promise<T> | T,
) => Promise<T>;

export interface HostedInvocation {
  withinChild?(observer: WithinChild): void;
  readonly view: RunView;
  runId(): string | undefined;
  /**
   * WHO this invocation's conversation belongs to — the identity its finished
   * checkpoint will carry (`conversationOwner`). A host's save in the middle
   * of the run stamps it too, so that save cannot leave a row naming nobody
   * (r3-45-hosting-1).
   */
  identity(): MemoryIdentity | undefined;
}

export type BindHostedInvocation = (invocation: HostedInvocation) => CombinedRecorder | undefined;

/** What the library reads live from a runner. */
export interface RunnerLive {
  /** Subscribe to every event as its producer made it — never served. */
  onRealEvent(listener: (event: AgentfootprintEvent) => void): Unsubscribe;
  /** The current (or last) run's committed root state, live and unserved; O(1). */
  liveState(): Readonly<Record<string, unknown>> | undefined;
  /** The current (or last) run's snapshot, live and unserved. */
  liveSnapshot(): RuntimeSnapshot | undefined;
  /** Agent-only transcript policy for a verified recipient, without running an agent. */
  readonly skillListingView?: (
    history: readonly LLMMessage[],
    identity: PermissionRequest['identity'],
  ) => Promise<readonly LLMMessage[]>;
  /** Agent-only execution port; never follows a later selected run. */
  readonly turn?: {
    run(
      input: AgentInput | string,
      options?: AgentRunOptions,
      bind?: BindHostedInvocation,
      captureEvidence?: boolean,
    ): Promise<HostedTurn>;
    resume(
      checkpoint: FlowchartCheckpoint,
      input?: unknown,
      options?: AgentRunOptions,
      bind?: BindHostedInvocation,
      captureEvidence?: boolean,
    ): Promise<HostedTurn>;
    /** The public doors no longer the class's own: this port does not call those. */
    replaced(): readonly TurnMethod[];
  };
  /** Agent-only host ownership transfer, captured synchronously from an actual result. */
  readonly pause?: {
    capture(outcome: RunnerPauseOutcome): PauseOwnership | undefined;
    abandon(checkpoint: FlowchartCheckpoint): Promise<void>;
  };
}

const taps = new WeakMap<object, RunnerLive>();

/** Register `runner`'s live taps — `RunnerBase` does, once per runner. Returns them. */
export function registerRunnerLive(runner: object, live: RunnerLive): RunnerLive {
  taps.set(runner, live);
  return live;
}

/** The live taps of `runner`, or `undefined` for a runner that is not a `RunnerBase`. */
export function runnerLive(runner: object): RunnerLive | undefined {
  return taps.get(runner);
}
