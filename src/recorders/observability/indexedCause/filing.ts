import { toWireJson } from '../../../lib/wireJson.js';
import type { RecordScope } from 'foottrace/cause';
import type { ArtifactMeta, ArtifactScope } from '../../../artifacts/types.js';
import { capturedRoot } from './capture.js';
import { ticketOf, type RecordedCauseTicket } from './ticket.js';

/** Scoped handle valid only for the duration of the awaited onCauseReady callback. */
export interface RecordedCauseInput {
  readonly scope: ArtifactScope;
  readonly ticket: RecordedCauseTicket;
}

type OnReady = (input: RecordedCauseInput) => void | Promise<void>;
interface Filing {
  readonly runId: string;
  readonly scope: ArtifactScope;
  readonly native: RecordScope;
  verified: boolean;
  ticket?: RecordedCauseTicket;
}
const pending = new WeakMap<object, Filing>();
const active = new WeakMap<object, RecordScope>();

/** Only the original object can consume the recording. It cannot be replayed
 * to acknowledge the same recording under a second scope or ticket. */
export function takeRecordedCause(input: RecordedCauseInput): RecordScope | undefined {
  const root = active.get(input);
  active.delete(input);
  return root;
}

/** Called only by the Agent's own successful finalization path. */
export function enrollRecordedCause(
  recording: object,
  runId: string | undefined,
  scope: ArtifactScope,
  onReady: OnReady,
): ((index: ArtifactMeta) => Promise<void>) | undefined {
  if (!runId) return;
  try {
    const native = capturedRoot(recording, runId, scope);
    pending.set(recording, { runId, scope, native, verified: false });
    return async (index) => {
      const ticket = pending.get(recording)?.ticket;
      pending.delete(recording);
      if (!ticket) return;
      try {
        if (toWireJson(ticket) !== toWireJson(ticketOf(index))) return;
        const input = Object.freeze({ scope, ticket });
        active.set(input, native);
        try {
          await onReady(input);
        } finally {
          active.delete(input);
        }
      } catch {
        // The recording already exists. The optional host hook may fail,
        // but it must never roll back that filing or change the answer.
      }
    };
  } catch {
    return;
  }
}

/** Compare only the detached root log facts. JSON cannot substitute a
 * different run, omit a marker or silently change a read prefix. */
export function verifyRecordedCause(
  recording: unknown,
  wire: unknown,
  snapshotRunId?: string,
): void {
  if (!recording || typeof recording !== 'object') return;
  const task = pending.get(recording);
  if (!task) return;
  try {
    const { native, runId, scope } = task;
    if (native.address.logRunId !== snapshotRunId) return;
    const saved = capturedRoot(wire, runId, scope);
    task.verified = toWireJson(native) === toWireJson(saved);
  } catch {
    pending.delete(recording);
  }
}

/** Pin the splitter's own digest while the actual index bytes are in hand.
 * Never borrow a mutable adapter ticket across the filing await. */
export function pinRecordedCause(
  recording: unknown,
  index: ArtifactMeta,
  bytes: number,
  digest: string,
): void {
  if (!recording || typeof recording !== 'object') return;
  const task = pending.get(recording);
  if (!task?.verified) return;
  try {
    const ticket = ticketOf(index);
    if (ticket.runId === task.runId && ticket.bytes === bytes && ticket.digest === digest)
      task.ticket = ticket;
  } catch {
    pending.delete(recording);
  }
}
