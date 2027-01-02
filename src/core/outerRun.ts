import type { FlowChart, RunEntry } from 'footprintjs';
import { buildEventMeta, type RunContext } from '../bridge/eventMeta.js';
import type { EventDispatcher } from '../events/dispatcher.js';
import type { RunnerOutcomePayload } from '../events/types.js';
import { chartDigest } from '../lib/chartDigest.js';
import { libraryVersion } from '../lib/libraryVersion.js';
import { SERVED_PLACEHOLDER } from '../redaction/placeholder.js';
import { isPaused } from './pause.js';
import { bindSetup } from './outerRun/declarations.js';
export { declareSetup } from './outerRun/declarations.js';

const type = 'agentfootprint.runner.outcome';
type Status = RunnerOutcomePayload['status'];
export type ObserveOuter = (
  entry: RunEntry,
) =>
  | ((context: RunContext, protectedRun: boolean, failed: boolean, value: unknown) => Promise<void>)
  | undefined;

function textAt(value: unknown, key: string) {
  if (!value || typeof value !== 'object') return undefined;
  const text: unknown = Object.getOwnPropertyDescriptor(value, key)?.value;
  return typeof text === 'string' ? text : undefined;
}

/** Invoked only for the owner of a native admission, never at a mounted stage.
 * Capture input at entry. Use the actual settled return, never state or the last token. */
export function outerObserver(
  runner: object,
  spec: FlowChart,
  id: string,
  dispatcher: EventDispatcher,
): ObserveOuter | undefined {
  const setup = bindSetup(runner, spec);
  if (setup.agent) return undefined;
  const name = textAt(runner, 'name') ?? id;
  let fingerprint: Promise<string | undefined> | undefined;
  return (entry) => {
    if (!dispatcher.hasListenersFor(type)) return undefined;
    const input =
      entry.kind === 'run'
        ? entry.options?.input
        : entry.mode === 'fresh'
        ? entry.checkpoint.sharedState
        : undefined;
    const question =
      entry.kind === 'run'
        ? textAt(input, 'message')
        : textAt(input, 'userMessage') ?? textAt(input, 'message');
    const models = setup.models.map((model) => model());
    fingerprint ??= chartDigest(spec.buildTimeStructure, setup.graphs).catch(() => undefined);
    return async (context, protectedRun, failed, value) => {
      const status: Status = failed ? 'failed' : isPaused(value) ? 'paused' : 'completed';
      const answer = setup.graph
        ? setup.finalNode !== undefined
          ? textAt(value, setup.finalNode)
          : undefined
        : typeof value === 'string'
        ? value
        : undefined;
      const digest = await fingerprint;
      const payload: RunnerOutcomePayload = protectedRun
        ? { schemaVersion: 1, status, redacted: true, chart: { id: SERVED_PLACEHOLDER } }
        : {
            schemaVersion: 1,
            status,
            chart: {
              id,
              name,
              version: setup.version ?? libraryVersion(),
              ...(digest && { digest }),
            },
            models,
            ...(question !== undefined && { question }),
            ...(status === 'completed' && answer?.trim() && { answer }),
          };
      dispatcher.dispatch({
        type,
        payload,
        meta: buildEventMeta({ runtimeStageId: 'runner-outcome#0' }, context),
      });
    };
  };
}
