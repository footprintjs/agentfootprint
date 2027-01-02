import { parseRuntimeStageId } from 'foottrace';
import { SUBFLOW_IDS, STAGE_IDS } from '../../lib/conventions.js';
import { isRegExpWhitespace, trimTrailing } from '../../lib/linearText.js';
import type { FlowchartCheckpoint, RunEntry } from 'footprintjs';
import { withCheckpointData } from '../../redaction/privateCaller.js';
import type { RunRedaction } from '../../redaction/runRedaction.js';
import type { EventServing } from '../../redaction/served.js';

const key = 'agentfootprintOuterQuestion';
interface Leg {
  readonly question?: string;
  paused: boolean;
  finalPath?: string;
  captured?: { delivered: string; prose: string };
}

const admitted = new WeakMap<object, Leg>();

export function admitLeg(invocation: object, question: string | undefined): Leg {
  const leg = { question, paused: false };
  admitted.set(invocation, leg);
  return leg;
}

// Only the declared terminal Agent can attest to the text it composed. The
// binding follows the native invocation, including concurrent uses of a runner.
// It never goes through sharedState, a checkpoint or a user-visible event.
const terminalScopes = new WeakMap<object, Leg>();

export function bindTerminal(
  invocation: object,
  bind: RunRedaction['bindScope'],
): RunRedaction['bindScope'] {
  return (scope, context, clones) => {
    bind(scope, context, clones);
    matchTerminal(invocation, scope, context.runtimeStageId);
  };
}

function matchTerminal(invocation: object, scope: unknown, address?: string): void {
  const leg = admitted.get(invocation);
  if (!leg?.finalPath || !address || !scope || typeof scope !== 'object') return;
  const { stageId, subflowPath } = parseRuntimeStageId(address);
  if (
    stageId !== STAGE_IDS.PREPARE_FINAL ||
    subflowPath !== leg.finalPath + '/' + SUBFLOW_IDS.FINAL
  )
    return;
  leg.captured = undefined;
  terminalScopes.set(scope, leg);
}

export function captureTerminal(scope: object, delivered: string, original: string | null): void {
  const leg = terminalScopes.get(scope);
  if (!leg || original === null || delivered === original) return;
  const prose = trimTrailing(original, isRegExpWhitespace);
  if (prose.trim() && delivered.startsWith(prose) && delivered.length > prose.length)
    leg.captured = { delivered, prose };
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
