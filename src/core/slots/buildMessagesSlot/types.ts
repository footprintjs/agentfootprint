import type { ContextRole, ContextSource } from '../../../events/types.js';
import type { CallOccurrenceKey } from '../../../lib/callOccurrence.js';

/**
 * A single message supplied by the caller. Structurally matches the
 * LLMMessage adapter type but local-aliased to keep this file free of
 * adapter-layer coupling.
 */
export interface InputMessage {
  readonly role: ContextRole;
  readonly content: string;
  readonly toolCallId?: string;
  readonly toolName?: string;
  readonly callOccurrenceKey?: CallOccurrenceKey;
  /** Set by the delivery stage on a message an Injection put here — the
   *  marker this slot attributes by. Mirrors `LLMMessage.injectedBy`. */
  readonly injectedBy?: {
    readonly injectionId: string;
    readonly flavor: ContextSource;
    readonly reason?: string;
    readonly iteration: number;
  };
}

export interface MessagesSlotConfig {
  /** Budget cap (chars). Default: 10000. Set from the public door as
   *  `contextBudget.messages` on `AgentOptions` / `LLMCallOptions`. */
  readonly budgetCap?: number;
  /**
   * Under the `listed` skill context only: each skill's registered body, by
   * id. A `read_skill` result that IS a body is the skill's delivery, so its
   * record credits the skill (`source: 'skill'`, `sourceId`: its id), as the
   * system-prompt row does under `declared`. Absent, every record as before.
   */
  readonly skillBodies?: ReadonlyMap<string, string>;
}

export interface MessagesSubflowState {
  [k: string]: unknown;
}
