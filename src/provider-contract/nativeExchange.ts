import type { LLMCallHooks } from './types.js';
import type { ObservedAttempt } from 'footprintjs';

const key = Symbol.for('agentfootprint.nativeGatewayExchange');
type Observe = (report: ObservedAttempt) => void;
type Armed = LLMCallHooks & { [key]?: Observe };

/** Ownership lasts only as long as this provider dispatch. */
export function bindExchange(hooks: LLMCallHooks, run: Observe) {
  let owner: Observe | undefined = run;
  const armed: Armed = {
    ...hooks,
    [key](report) {
      owner?.(report);
    },
  };
  return {
    hooks: armed as LLMCallHooks,
    close() {
      owner = undefined;
    },
  };
}

/** Count the adapter's own exchange from actual send through decoding.
 * Cancellation of a partially consumed stream closes an unfinished attempt. */
export function gatewayExchange(hooks: LLMCallHooks | undefined, stream: boolean) {
  const observe = (hooks as Armed | undefined)?.[key];
  if (!observe) return;
  let startedAt: number | undefined;
  return {
    sent() {
      startedAt = Date.now();
    },
    end(outcome: ObservedAttempt['outcome']) {
      if (startedAt === undefined) return;
      const begin = startedAt;
      startedAt = undefined;
      try {
        observe({
          source: 'invokeModelGateway',
          target: stream ? 'model.gateway.stream.http' : 'model.gateway.invoke.http',
          startedAt: begin,
          durationMs: Math.max(0, Date.now() - begin),
          outcome,
          attempt: 1,
          of: 1,
        });
      } catch {
        /* Optional telemetry cannot replace a provider result or an abort. */
      }
    },
  };
}
