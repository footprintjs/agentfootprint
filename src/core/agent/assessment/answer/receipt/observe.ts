import type { TypedScope } from 'footprintjs';
import type { TextSpan } from '../../../../../integrity/negative-claim/units.js';
import { callOccurrenceField, type CallOccurrenceKey } from '../../../../../lib/callOccurrence.js';
import { retainedStateValue } from '../../../../../redaction/runRedaction.js';
import {
  executionClaimContext,
  sealExecutionClaimTurn,
} from '../../../scripts/executionEvidence.js';
import type { RouteBranch } from '../../../stages/route.js';
import type { AgentState } from '../../../types.js';
import { MAX_EXECUTION_CLAIM_PROSE_CHARS } from './check/bounds.js';
import { assessExecutionClaims, type ExecutionClaimAssessment } from './check/check.js';

import { operationalGaps, type OperationalGaps } from './check/operations.js';
import { signInIsMissing } from '../../../missingSignIn.js';

type Scope = TypedScope<AgentState>;
type RouteDecider = (scope: Scope) => RouteBranch | Promise<RouteBranch>;

type Finding = ExecutionClaimAssessment['findings'][number];

export interface RecordedExecutionClaimAssessment extends ExecutionClaimAssessment {
  readonly operational?: OperationalGaps;
  readonly findings: readonly (Finding & {
    readonly callOccurrenceKey?: CallOccurrenceKey;
    readonly span?: TextSpan;
  })[];
}

/** Run the receipt check after Route has accepted the answer for delivery. */
export function withExecutionClaimAssessment(
  decide: RouteDecider,
  options: {
    readonly observeOperations?: boolean;
    readonly structured: boolean;
    readonly isHumanTurn?: () => boolean;
    readonly captureSpans?: () => boolean;
  },
): RouteDecider {
  function observe(scope: Scope, branch: RouteBranch): RouteBranch {
    if (branch !== 'final') return branch;
    const human = options.isHumanTurn?.() !== false;
    if (!human && !options.observeOperations) return branch;
    const reply = options.structured ? undefined : scope.llmLatestContent;
    const couldClaimExecution =
      typeof reply === 'string' &&
      (reply.length > MAX_EXECUTION_CLAIM_PROSE_CHARS || /\bcode\b/iu.test(reply));
    const checkCode = human && (couldClaimExecution || 'codeExecutionReceipt' in scope);
    const operational =
      options.observeOperations && typeof reply === 'string' ? operationalGaps(reply) : undefined;
    if (!checkCode && !operational) return branch;
    if (
      scope.messageDeniedReason !== undefined ||
      scope.unsupportedValues?.refused === true ||
      scope.answerValidationBlocked === true ||
      scope.llmLatestStopReason === 'refusal' ||
      signInIsMissing(scope)
    )
      return branch;

    // A later prose question can refer to a completed structured turn's receipts.
    if (checkCode) sealExecutionClaimTurn(scope);
    if ((!checkCode || !couldClaimExecution) && !operational) return branch;
    if (typeof reply !== 'string') return branch;
    const retained = retainedStateValue(scope, 'llmLatestContent', reply) === reply;
    if (!retained || !checkCode || !couldClaimExecution) {
      // A retention decision must not turn off protection at delivery. Do
      // not keep the category of an assertion whose text was suppressed.
      if (operational)
        scope.answerExecutionClaims = {
          complete: retained,
          findings: [],
          operational: retained ? operational : { unavailable: 'unverified' },
        };
      return branch;
    }

    const { occurrences, ...context } = executionClaimContext(scope);
    const spans: TextSpan[] | undefined = options.captureSpans?.() === true ? [] : undefined;
    const assessment = assessExecutionClaims({
      reply,
      ...context,
      ...(spans !== undefined && {
        captureSpan: (span: TextSpan) => {
          spans.push(span);
        },
      }),
    });
    if (assessment === undefined && operational !== undefined)
      scope.answerExecutionClaims = { complete: true, findings: [], operational };
    if (assessment !== undefined) {
      scope.answerExecutionClaims = {
        ...assessment,
        ...(operational && { operational }),
        findings: assessment.findings.map((finding, ordinal) => {
          const span = spans?.[ordinal];
          const row = span === undefined ? finding : { ...finding, span };
          const provedByExit =
            (finding.claim === 'ran-code' && finding.outcome === 'verified') ||
            (finding.claim === 'no-code' && finding.outcome === 'contradicted');
          return provedByExit && finding.target !== 'unresolved'
            ? { ...row, ...callOccurrenceField(occurrences[finding.target]) }
            : row;
        }),
      };
    }
    return branch;
  }

  return (scope) => {
    const branch = decide(scope);
    return typeof branch === 'string'
      ? observe(scope, branch)
      : branch.then((next) => observe(scope, next));
  };
}
