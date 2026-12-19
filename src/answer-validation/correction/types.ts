import type { AttemptCategory } from 'footprintjs';
import type { AnswerToolCallsView } from '../types.js';

/** Host-authenticated references. IDs are opaque and unique in the host's authorized history. */
interface Link {
  readonly runId: string;
  readonly messageId: string;
}

/**
 * One assertion about *all* executions of one tool in one completed run.
 * The host supplies the authenticated history. Never infer a claim, author
 * or display from draft text, an assessment label or a transport event.
 */
export interface ActionClaimInput {
  /** Author of this assertion, including any change made after generation. */
  readonly prior: Link & {
    readonly author: 'model' | 'parser' | 'app' | 'renderer' | 'framework' | 'unknown';
    readonly delivery: 'displayed' | 'intercepted' | 'unknown';
  };
  /** Exact assertion in that message. Omit for unlinked prose. */
  readonly claim?: Link & {
    readonly tool: string;
    /** Approved short topic, e.g. “rain” or “CPU”. Never a model-supplied name. */
    readonly displayName: string;
    readonly calls: number;
    /** When present, the exact number of those executions claimed to have timed out. */
    readonly timeouts?: number;
  };
  readonly record?: {
    readonly runId: string;
    readonly completed: true;
    /** Retain the original AnswerValidationContext.toolCalls for this completed run. */
    readonly toolCalls: AnswerToolCallsView;
    /** Project only failed tool rows with engine categories from this run's
     * call-not-completed reasons. Never provider attempts or exception text. */
    readonly failures?: readonly {
      readonly runId: string;
      readonly toolCallId: string;
      readonly toolName: string;
      readonly outcome: 'failed';
      readonly category: AttemptCategory;
    }[];
  };
  /** Whether the person challenged this assertion before the reply. */
  readonly challenged: boolean;
  /** Host receipt linked to the original message. Keep the actual model words
   * private. A spent feedback opportunity with no answer has no text. */
  readonly model?: Link & {
    readonly author: 'model';
    readonly feedback: boolean;
    readonly text?: string;
  };
}

/** Only reply.text is intended for display. A reply is never proof the user saw it. */
export interface ActionClaimAssessment {
  readonly verdict: 'contradicted' | 'confirmed' | 'unverified' | 'withheld';
  readonly decision:
    | 'model-admission'
    | 'framework-correction'
    | 'confirmation'
    | 'uncertain'
    | 'prevention'
    | 'no-action'
    | 'withheld';
  readonly prior?: ActionClaimInput['prior'];
  readonly timing?: 'before-challenge' | 'after-challenge' | 'after-feedback';
  readonly reply?: { readonly author: 'model' | 'framework'; readonly text: string };
}

/** Live host ports only. The host owns policy, budgets and the durable
 * one-attempt reservation for each prior assertion across retries. */
export interface ActionCorrectionPolicy {
  /** Current authority to use this record and deliver the permitted correction. */
  authorized(): boolean;
  /** Supply only if correcting the model is permitted. Called at most once
   * per invocation. Capture the unmodified reply in authorized history. */
  attempt?(facts: {
    /** Only the count and/or outcomes disproved by this record. */
    readonly assertion: string;
    readonly observation: string;
    readonly challenged: boolean;
  }):
    | { readonly author: 'model'; readonly text: string }
    | undefined
    | Promise<{ readonly author: 'model'; readonly text: string } | undefined>;
}
