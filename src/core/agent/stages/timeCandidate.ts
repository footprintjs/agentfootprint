import type { TypedScope } from 'footprintjs';
import {
  applyWithJsonReader,
  type OutputSchemaParser,
} from '../../../answer-validation/outputSchema.js';
import { copyJson } from '../../../lib/boundedJson.js';
import { utf8Length } from '../../../lib/utf8.js';
import {
  judgeAnswer,
  describeFailure,
  type ResolvedOutputEnforcement,
  type OutputFailure,
} from '../outputEnforcement.js';
import type { AgentState } from '../types.js';

import { captureValidationCandidate, prechecked } from './validationCandidate.js';
import { sameDecimalValue } from '../evidence/numberPrecision.js';

// Compare the numeric source token before invoking any transforming schema.
// Otherwise a rounded neighbour could borrow support from the question.
function checkNumber(_key: string, value: unknown, context?: { source?: string }): unknown {
  if (
    typeof value === 'number' &&
    (!Number.isFinite(value) ||
      Object.is(value, -0) ||
      (Number.isInteger(value) && !Number.isSafeInteger(value)) ||
      (context !== undefined &&
        (!context.source || !sameDecimalValue(context.source, String(value)))))
  ) {
    throw new Error('The declared time check requires lossless JSON numbers.');
  }
  return value;
}

function readCandidate(json: string): unknown {
  return JSON.parse(json, (key: string, value: unknown, context?: { source?: string }) =>
    checkNumber(key, value, context ?? {}),
  );
}

// The reliability gate has already judged this input if the output chain
// replaced a candidate that passed the same parser on this provider call.
export function acceptedBeforeChain(
  scope: TypedScope<AgentState>,
  raw: string,
  parser: OutputSchemaParser<unknown>,
): boolean {
  // A middleware can mark its result changed even when the bytes are identical.
  if (raw === scope.llmLatestContent) return false;
  return prechecked(scope, raw, parser) !== undefined || judgeAnswer(raw, parser) === undefined;
}

// The schema may normalize or transform its input. No second invocation on
// the same answer, including under an observing validator. Only this Route
// stage can reuse the actual admitted bytes. No parser or raw draft in state.
export function judgeTimeCandidate(
  scope: TypedScope<AgentState>,
  enforcement: ResolvedOutputEnforcement,
  attempt: number,
): OutputFailure | undefined {
  const raw = scope.llmLatestContent;
  const limit = enforcement.timeCandidateBytes;
  try {
    if (limit === undefined) {
      return captureValidationCandidate(scope, enforcement.parser, attempt)
        ? undefined
        : judgeAnswer(raw, enforcement.parser);
    }
    if (raw.length > limit || utf8Length(raw) > limit)
      throw new Error('The typed time candidate exceeds the configured size limit.');
    const admit = (parsed: unknown) => JSON.stringify(copyJson(parsed, limit, true), checkNumber);
    if (
      !captureValidationCandidate(scope, enforcement.parser, attempt, {
        read: readCandidate,
        admit,
      })
    ) {
      const admitted = admit(applyWithJsonReader(raw, enforcement.parser, readCandidate));
      if (admitted !== raw) scope.llmLatestContent = admitted;
    }
    return undefined;
  } catch (error) {
    return describeFailure(error);
  }
}
