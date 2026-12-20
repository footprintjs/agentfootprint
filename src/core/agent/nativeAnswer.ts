/** Admission shared by the provider reliability check and Route's final judgement. */
import { decodeStructuredAnswer } from '../../answer-validation/structured/decode.js';
import type { OutputFailure } from './outputEnforcement.js';

/**
 * Inspect the original text before parsing can erase a duplicate member or
 * round a numeric token. The application parser still owns the field contract.
 * A findings envelope is part of this text, even when peeled for that parser.
 */
export function nativeJsonFailure(text: string): OutputFailure | undefined {
  const admitted = decodeStructuredAnswer(text);
  if (admitted.ok) return;
  return {
    stage: 'json-parse',
    error:
      admitted.reason === 'invalid-json'
        ? 'Native output must be a single JSON value without fences or prose.'
        : 'Native output contains ambiguous or unsafe JSON or exceeds the supported size or depth.',
  };
}
