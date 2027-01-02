import type { FlowChart, RunEntry } from 'footprintjs';
import { buildEventMeta, type RunContext } from '../bridge/eventMeta.js';
import type { EventDispatcher } from '../events/dispatcher.js';
import type { RunnerOutcomePayload } from '../events/types.js';
import { chartDigest, DIGEST_OF } from '../lib/chartDigest.js';
import { libraryVersion } from '../lib/libraryVersion.js';
import { withheldOutcome } from '../redaction/withheldOutcome.js';
import { admitLeg, originalQuestion, textAt } from './outerRun/leg.js';
export { keepPausedQuestion, bindTerminal, captureTerminal } from './outerRun/leg.js';
import { bindSetup } from './outerRun/declarations.js';
export { declareSetup } from './outerRun/declarations.js';

const type = 'agentfootprint.runner.outcome';
type Status = RunnerOutcomePayload['status'];
export type ObserveOuter = (
  entry: RunEntry,
  invocation: object,
) =>
  | ((context: RunContext, protectedRun: boolean, failed: boolean, value: unknown) => Promise<void>)
  | undefined;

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
  return (entry, invocation) => {
    const question = originalQuestion(entry);
    const leg = admitLeg(invocation, question);
    if (!dispatcher.hasListenersFor(type)) return undefined;
    const declared = setup.resolve();
    const models = declared.models.map(({ path, read }) => ({
      at: path.join('/') || '.',
      ...read(),
    }));
    if (declared.terminal?.every((id) => !id.includes('/')))
      leg.finalPath = declared.terminal.join('/');
    fingerprint ??= chartDigest(spec.buildTimeStructure, declared.graphs).catch(() => undefined);
    return async (context, protectedRun, failed, value) => {
      const status: Status = failed ? 'failed' : leg.paused ? 'paused' : 'completed';
      const answer = setup.graph
        ? setup.finalNode !== undefined
          ? textAt(value, setup.finalNode)
          : undefined
        : typeof value === 'string'
        ? value
        : undefined;
      const durationMs = Math.max(0, Date.now() - context.runStartMs);
      const digest = await fingerprint;
      const ownAnswer =
        leg.captured && leg.captured.delivered === answer ? leg.captured.prose : undefined;
      const noAnswer = setup.graph && setup.finalNode === undefined ? 'several-ends' : 'not-text';
      const payload: RunnerOutcomePayload = protectedRun
        ? withheldOutcome(
            status,
            durationMs,
            status === 'completed' && !answer?.trim() ? noAnswer : undefined,
          )
        : {
            schemaVersion: 1,
            status,
            durationMs,
            chart: {
              id,
              name,
              version: setup.version ?? libraryVersion(),
              ...(digest && { digest, digestOf: DIGEST_OF }),
            },
            models,
            ...(question !== undefined && { question }),
            ...(status === 'completed' &&
              (answer?.trim() ? { answer, ...(ownAnswer && { ownAnswer }) } : { noAnswer })),
          };
      dispatcher.dispatch({
        type,
        payload,
        meta: buildEventMeta({ runtimeStageId: 'runner-outcome#0' }, context),
      });
    };
  };
}
