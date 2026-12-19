import { stableJson } from '../../lib/stableJson.js';
import type { AnswerValidationReport } from '../../answer-validation/types.js';
import type { Agent } from '../../core/Agent.js';
import { isInputPause, isPaused } from '../../core/pause.js';
import {
  decideDelivery,
  withheld,
  type AnswerDelivery,
  type AnswerDeliveryOptions,
} from './decision.js';

export type { AnswerDelivery, AnswerDeliveryOptions } from './decision.js';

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
  const policy = Object.freeze({ ...options });
  if (policy.mode !== undefined && policy.mode !== 'strict' && policy.mode !== 'review')
    throw new Error('Unknown answer delivery policy.');
  let consumed = false;
  async function settle(): Promise<AnswerDelivery | (() => AnswerDelivery)> {
    if (consumed) return { kind: 'consumed' };
    consumed = true;
    const cancelled = { kind: 'cancelled' } as const;
    const stopped = () => policy.signal?.aborted === true;
    try {
      if (stopped()) return cancelled;
      if (policy.allowed() !== true) return withheld;
      const prior = agent.checkpoint()?.runId;
      const outcome = await invoke();
      if (stopped()) return cancelled;
      if (policy.allowed() !== true) return withheld;
      if (isPaused(outcome)) return { kind: isInputPause(outcome) ? 'ask' : 'paused' };
      if (typeof outcome !== 'string' || agent.outputContractUnmet()) return withheld;
      const assessment = await agent.assessment();
      if (stopped()) return cancelled;
      if (policy.allowed() !== true) return withheld;
      // The public run result is caller data. Require the same bytes and
      // checks in the served record, including after redaction.
      const state = agent.getLastSnapshot()?.sharedState;
      const checkpoint = agent.checkpoint();
      const reply = checkpoint?.history.at(-1);
      if (
        !state ||
        !checkpoint?.runId ||
        checkpoint.runId === prior ||
        reply?.role !== 'assistant' ||
        reply.content !== outcome ||
        state.answerValidationBlocked
      )
        return withheld;
      const retained = state.answerValidation as AnswerValidationReport | undefined;
      const live = agent.answerValidation();
      if (live || retained) {
        if (
          !retained ||
          !live ||
          !retained.candidateDigest ||
          stableJson(retained) !== stableJson(live)
        )
          return withheld;
      } else if (state.answerGuarantee !== 'none') return withheld;
      const render = () => decideDelivery(outcome, assessment, retained, policy);
      const decision = render();
      if (!('text' in decision)) return decision;
      // Cross the async boundary before checking the complete grant again.
      // A sibling field or a queued authorization change can revoke an
      // earlier permission while composing even a single message.
      return () => {
        try {
          if (stopped()) return cancelled;
          if (policy.allowed() !== true) return withheld;
          const current = render();
          if (
            current.kind !== decision.kind ||
            !('text' in current) ||
            current.text !== decision.text ||
            policy.allowed() !== true
          )
            return withheld;
          return stopped() ? cancelled : current;
        } catch {
          return withheld;
        }
      };
    } catch {
      // Authorization and execution errors have no answer payload. Never
      // reconstruct a candidate from a token, thrown message or turn_end.
      return stopped() ? cancelled : withheld;
    }
  }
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
