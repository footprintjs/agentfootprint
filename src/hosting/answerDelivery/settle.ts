import { fieldGrants, type checkNotes } from './notes.js';
import { ownData } from '../../lib/boundedJson.js';
import { isSaidByPerson } from '../../lib/saidByPerson.js';
import { stableJson } from '../../lib/stableJson.js';
import type { LLMMessage } from '../../provider-contract/types.js';
import { assessAnswer } from '../../time-travel/assessAnswer.js';
import type { AnswerValidationReport } from '../../answer-validation/types.js';
import type { Agent } from '../../core/Agent.js';
import { isInputPause, isPaused } from '../../core/pause.js';
import {
  decideDelivery,
  withheld,
  type AnswerDelivery,
  type AnswerDeliveryOptions,
} from './decision.js';

// A field mask inside history need not change a check count. Compare the
// current turn's calls and results, leaving unrelated fields and prior turns out.
function retainedLookups(history: unknown, live: readonly LLMMessage[]): boolean {
  if (!Array.isArray(history)) return false;
  let found = false;
  for (let i = live.length - 1; i >= 0; i--) {
    const message = live[i];
    if (isSaidByPerson(message)) break;
    const result = message.role === 'tool';
    if (!result && !message.toolCalls?.length) continue;
    const saved = ownData(history[i]);
    if (saved.role !== message.role) return false;
    const bytes = stableJson(result ? message : message.toolCalls);
    if (!bytes || bytes !== stableJson(result ? saved : saved.toolCalls)) return false;
    if (result) found = true;
  }
  return found;
}

export function prepareDelivery(
  agent: Agent,
  invoke: () => ReturnType<Agent['run']>,
  options: AnswerDeliveryOptions,
  capture?: ReturnType<typeof checkNotes>['capture'],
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
      const served = agent.getLastSnapshot();
      const state = served?.sharedState;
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
      const snapshot = retained && stableJson(retained);
      if (live || retained) {
        if (!retained || !live || !retained.candidateDigest || snapshot !== stableJson(live))
          return withheld;
      } else if (state.answerGuarantee !== 'none') return withheld;
      else if (policy.reviewProse && policy.mode !== 'strict') {
        // assessment() reads live state. Require its checks to survive
        // redaction before even passing the answer to the review callback.
        if (!retainedLookups(state.history, checkpoint.history)) return withheld;
        const saved = assessAnswer({ snapshot: served });
        if (
          saved.keptOut?.length ||
          saved.reasons.length ||
          stableJson(saved.checked) !== stableJson(assessment?.checked)
        )
          return withheld;
      }
      const render = () => {
        const grants = fieldGrants(policy.authorizeField);
        const result = decideDelivery(
          outcome,
          assessment,
          retained,
          grants ? { ...policy, authorizeField: grants.read } : policy,
        );
        return { result, grants };
      };
      const { result: decision, grants } = render();
      if (!('text' in decision)) return decision;
      // Cross the async boundary before checking the complete grant again.
      // A sibling field or a queued authorization change can revoke an
      // earlier permission while composing even a single message.
      const release = (): AnswerDelivery => {
        try {
          if (stopped()) return cancelled;
          if (policy.allowed() !== true) return withheld;
          const { result: current, grants: now } = render();
          if (
            current.kind !== decision.kind ||
            grants?.signature() !== now?.signature() ||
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
      if (capture && retained && grants?.shown.size) {
        capture({
          grant: (field) => grants.shown.get(field),
          content: outcome,
          report: retained,
          current() {
            if (!('text' in release())) return false;
            const latest = agent.checkpoint();
            const last = latest?.history.at(-1);
            const saved = agent.getLastSnapshot()?.sharedState;
            const current = agent.answerValidation();
            return (
              !!saved &&
              !saved.answerValidationBlocked &&
              !agent.outputContractUnmet() &&
              latest?.runId === checkpoint.runId &&
              last?.role === 'assistant' &&
              last.content === outcome &&
              !!current &&
              stableJson(current) === snapshot &&
              !!saved.answerValidation &&
              stableJson(saved.answerValidation) === snapshot
            );
          },
        });
      }
      return release;
    } catch {
      // Authorization and execution errors have no answer payload. Never
      // reconstruct a candidate from a token, thrown message or turn_end.
      return stopped() ? cancelled : withheld;
    }
  }
  return settle;
}
