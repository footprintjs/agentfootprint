import type { FlowchartCheckpoint, RunEntry } from 'footprintjs';
import { withCheckpointData } from '../../redaction/privateCaller.js';
import type { EventServing } from '../../redaction/served.js';

const key = 'agentfootprintOuterQuestion';
interface Leg {
  readonly question?: string;
  paused: boolean;
}

const admitted = new WeakMap<object, Leg>();

export function admitLeg(invocation: object, question: string | undefined): Leg {
  const leg = { question, paused: false };
  admitted.set(invocation, leg);
  return leg;
}

function field(value: unknown, name: string): unknown {
  return value && typeof value === 'object'
    ? Object.getOwnPropertyDescriptor(value, name)?.value
    : undefined;
}

export function textAt(value: unknown, key: string) {
  const text = field(value, key);
  return typeof text === 'string' ? text : undefined;
}

export function originalQuestion(entry: RunEntry): string | undefined {
  const checkpoint =
    entry.kind === 'resume' && entry.mode === 'fresh' ? entry.checkpoint : undefined;
  const state = checkpoint?.sharedState;
  const question =
    entry.kind === 'run'
      ? field(entry.options?.input, 'message')
      : field(checkpoint, key) ??
        field(state, 'userMessage') ??
        field(field(state, 'graphInput'), 'message');
  return typeof question === 'string' ? question : undefined;
}

/** Called at the one native pause decision. A later step can overwrite the channel
 * named current, so save the initial question on the returned checkpoint. Never
 * copy protected text. A legacy Agent has no admitted leg and keeps its checkpoint. */
export function keepPausedQuestion(
  invocation: object,
  checkpoint: FlowchartCheckpoint,
  serving: EventServing | undefined,
): FlowchartCheckpoint {
  const leg = admitted.get(invocation);
  if (!leg) return checkpoint;
  leg.paused = true;
  if (leg.question === undefined || !serving || serving.active()) return checkpoint;
  if (
    field(checkpoint.sharedState, 'userMessage') === leg.question ||
    field(field(checkpoint.sharedState, 'graphInput'), 'message') === leg.question
  )
    return checkpoint;
  // Keep this on the caller's private checkpoint. Replaying it as chart
  // state would put it in the next snapshot, even under a stricter policy.
  return withCheckpointData(checkpoint, { [key]: leg.question });
}
