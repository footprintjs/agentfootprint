import type { CheckInDecision } from '../../../../checkin.js';
import type { CallOccurrenceKey } from '../../../../../lib/callOccurrence.js';
import type { SignInDeclined } from '../resume/answerOnce.js';

/** Ephemeral values for one existing resume door; never checkpoint state. */
export interface ResumeCallFrame {
  readonly toolName: string;
  readonly toolCallId: string;
  readonly callOccurrenceKey?: CallOccurrenceKey;
  readonly startMs: number;
}

export interface ResumeConsentFrame extends ResumeCallFrame {
  readonly consentDecision: CheckInDecision;
  readonly runSignal: AbortSignal | undefined;
}

export interface ResumeSignInFrame extends ResumeCallFrame {
  /** Present when the person said no: the call does not run (`resume/answerOnce.ts` · `declineSignIn`). */
  readonly declined?: SignInDeclined;
}

export interface ResumeResultFrame extends ResumeCallFrame {
  readonly input: unknown;
  readonly answerRecorded?: true;
}
