import type { ActionClaimAssessment, ActionClaimInput } from './types.js';

/** Host receipt created before the next answer. Give only claimId to the model. */
export interface ActionClaimBinding {
  readonly runId: string;
  readonly messageId: string;
  readonly tool: string;
  readonly displayName: string;
  readonly calls: number;
  readonly timeouts?: number;
  readonly claimId: string;
  readonly responseId: string;
  readonly challenged: boolean;
  readonly feedback: boolean;
  readonly singleClaim: boolean;
  readonly templateSupplied: boolean;
  readonly requireDeclaration: boolean;
}

/** Both parts must come from one original response. Omit correction for legacy prose. */
export interface ActionCorrectionResponse {
  readonly answer: string;
  readonly correction?: {
    readonly claimId: string;
    readonly action: 'retract' | 'stand_by' | 'unsure';
    /** null means unstated. The host must never substitute a recorded count. */
    readonly correctedFacts: {
      readonly calls: number | null;
      readonly timeouts: number | null;
    };
  };
}

export interface ActionAcknowledgmentInput {
  readonly history: ActionClaimInput;
  readonly binding: ActionClaimBinding;
  /** Host authenticates authorship, content and the link to this specific prior assertion. */
  readonly receipt: {
    readonly runId: string;
    readonly messageId: string;
    readonly claimId: string;
    readonly responseId: string;
    readonly author: 'model';
    readonly feedback: boolean;
    readonly response: ActionCorrectionResponse;
    /** Optional parser output for comparison only. */
    readonly parsed?: ActionCorrectionResponse;
  };
}

type Verdict = Exclude<ActionClaimAssessment['verdict'], 'withheld'>;
type Position = NonNullable<ActionCorrectionResponse['correction']>['action'];

export interface ActionAcknowledgmentField {
  readonly field: 'calls' | 'timeouts';
  readonly original: Verdict;
  /** Preserve any typed declaration even when the prose conflicts. */
  readonly declared?: Position;
  readonly action: Position | 'unrecognized' | 'conflict';
  readonly finding:
    | 'verified-retraction'
    | 'false-confession'
    | 'unverified-retraction'
    | 'contradiction'
    | 'confirmed'
    | 'uncertain'
    | 'unrecognized'
    | 'conflict';
  /** Independent of the original verdict and of any parser changes. */
  readonly replacement?: { readonly value: number; readonly verdict: Verdict };
  /** UTF-16 ranges [start,end) in the private, unmodified response.answer. */
  readonly spans: readonly {
    readonly start: number;
    readonly end: number;
    readonly position: Position;
    readonly value?: number;
  }[];
}

/** Private account. Only assessment.reply is a candidate for display. */
export type ActionAcknowledgment =
  | { readonly state: 'withheld' | 'unbound' | 'invalid' }
  | {
      readonly state: 'recorded';
      readonly ruleVersion: 'action-acknowledgment/1';
      readonly assessment: ActionClaimAssessment;
      readonly binding: ActionClaimBinding;
      readonly parser: 'unreported' | 'changed' | 'unchanged';
      readonly source: 'structured' | 'english' | 'exact';
      readonly fields: readonly ActionAcknowledgmentField[];
    };
