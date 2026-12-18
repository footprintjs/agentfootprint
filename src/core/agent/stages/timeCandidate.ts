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

// The schema may normalize or transform its input. No second invocation on
// the same answer, including under an observing validator. Only this Route
// stage can reuse the actual admitted bytes. No parser or raw draft in state.
const canonical = new WeakMap<object, string | null>();
export function judgeTimeCandidate(
  scope: TypedScope<AgentState>,
  enforcement: ResolvedOutputEnforcement,
): OutputFailure | undefined {
  const raw = scope.llmLatestContent;
  const limit = enforcement.timeCandidateBytes;
  if (limit === undefined) return judgeAnswer(raw, enforcement.parser);
  canonical.set(scope, null);
  try {
    if (raw.length > limit || utf8Length(raw) > limit)
      throw new Error('The typed time candidate exceeds the configured size limit.');
    const parsed = applyWithJsonReader(raw, enforcement.parser, readCandidate);
    const admitted = JSON.stringify(copyJson(parsed, limit, true), checkNumber);
    canonical.set(scope, admitted);
    if (admitted !== raw) scope.llmLatestContent = admitted;
    return undefined;
  } catch (error) {
    return describeFailure(error);
  }
}

export function validationParserFor(
  scope: TypedScope<AgentState>,
  parser: OutputSchemaParser<unknown>,
): OutputSchemaParser<unknown> {
  const accepted = canonical.get(scope);
  if (accepted === undefined) return parser;
  const matches = accepted !== null && accepted === scope.llmLatestContent;
  return {
    parse: (value: unknown) => {
      if (!matches) throw new Error('The time check has no admitted JSON candidate.');
      return value;
    },
  };
}
