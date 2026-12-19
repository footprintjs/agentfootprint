import type { Agent } from '../../core/Agent.js';
import type { AnswerDelivery, AnswerDeliveryOptions } from './decision.js';
import { prepareDelivery } from './settle.js';

export type { AnswerDelivery, AnswerDeliveryOptions } from './decision.js';
export { guardedTurn, type GuardedTurnOptions, type DeliverySurface } from './guarded.js';

/**
 * Settle one new invocation before sending answer text. Pass a dedicated agent
 * and its run or resume operation. Do not reuse the agent until delivery settles.
 * Keep this handle for reconnects. Exactly one reader may consume the answer.
 * The host owns a durable delivery key across processes and rechecks permissions.
 */
export function answerDelivery(
  agent: Agent,
  invoke: () => ReturnType<Agent['run']>,
  options: AnswerDeliveryOptions,
) {
  const settle = prepareDelivery(agent, invoke, options);
  return {
    async read(): Promise<AnswerDelivery> {
      const pending = await settle();
      return typeof pending === 'function' ? pending() : pending;
    },
    async *text(): AsyncIterable<string> {
      const pending = await settle();
      if (typeof pending !== 'function') return;
      const result = pending();
      if ('text' in result) yield result.text;
    },
  };
}
