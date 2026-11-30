import { readOwnList } from '../../../../../../lib/boundedJson.js';
import { ownValue } from '../../../../../../recorders/observability/recordingParts/format.js';
import {
  completedTurnStillAllowed,
  readDeliveredTurn,
  type CompletedAgentTurn,
} from '../../../../turnEvidence/completedTurnHandle.js';
import { isRecord } from '../../../../turnEvidence/source.js';
import { MAX_EXECUTION_CLAIM_FINDINGS } from '../check/bounds.js';
import { deliveredBinding, finalNode, type CommitAddress } from './binding.js';
import { executionWitness, type ExecutionWitness } from './witness.js';

type Assertion = {
  readonly ordinal: number;
  readonly span: { readonly start: number; readonly end: number };
  readonly assessment: CommitAddress & {
    readonly key: 'answerExecutionClaims';
    readonly path: string;
  };
} & (
  | { readonly outcome: 'open'; readonly reason: 'evidence-unavailable' }
  | { readonly outcome: 'verified' | 'contradicted'; readonly witness: ExecutionWitness }
);

type Result =
  | { readonly status: 'unavailable' }
  | {
      readonly status: 'ready';
      readonly check: 'execution-assertion';
      readonly version: 1;
      readonly response: CommitAddress;
      readonly rows: readonly Assertion[];
    };
const unavailable = Object.freeze({ status: 'unavailable' } as const);

/** The current-turn projection uses the host capability and the native recording for both reads. */
export async function readDeliveredExecutionClaims(
  owner: object,
  handle: CompletedAgentTurn | undefined,
): Promise<Result> {
  try {
    const read = await readDeliveredTurn(owner, handle, finalNode);
    if (read.status !== 'ready' || read.child === undefined) return unavailable;
    const binding = deliveredBinding(read.turn, read.child);
    if (
      binding === undefined ||
      !isRecord(binding.report) ||
      ownValue(binding.report, 'complete') !== true
    )
      return unavailable;
    const findings = readOwnList(
      ownValue(binding.report, 'findings'),
      MAX_EXECUTION_CLAIM_FINDINGS,
    );
    if (findings === undefined || findings.unread !== 0 || findings.entries.length === 0)
      return unavailable;

    const rows: Assertion[] = [];
    let previousEnd = 0;
    for (const [ordinal, finding] of findings.entries.entries()) {
      if (!isRecord(finding)) continue;
      const span = ownValue(finding, 'span');
      if (!isRecord(span)) continue;
      const claim = ownValue(finding, 'claim');
      const target = ownValue(finding, 'target');
      const outcome = ownValue(finding, 'outcome');
      const start = ownValue(span, 'start');
      const end = ownValue(span, 'end');
      if (
        (claim !== 'ran-code' && claim !== 'no-code') ||
        (target !== 'current' && target !== 'previous' && target !== 'unresolved') ||
        (outcome !== 'verified' && outcome !== 'contradicted' && outcome !== 'unverified') ||
        typeof start !== 'number' ||
        !Number.isSafeInteger(start) ||
        start < 0 ||
        typeof end !== 'number' ||
        !Number.isSafeInteger(end) ||
        end <= start ||
        end > binding.text.length
      )
        continue;
      if (start < previousEnd) return unavailable;
      previousEnd = end;
      const assertion = {
        ordinal,
        span: { start, end },
        assessment: {
          ...binding.route,
          key: 'answerExecutionClaims' as const,
          path: `/findings/${ordinal}`,
        },
      };
      const witness =
        target === 'current' && outcome !== 'unverified'
          ? executionWitness(binding, read.turn, finding)
          : undefined;
      rows.push(
        witness === undefined || outcome === 'unverified'
          ? { ...assertion, outcome: 'open', reason: 'evidence-unavailable' }
          : { ...assertion, outcome, witness },
      );
    }
    if (rows.length === 0 || !(await completedTurnStillAllowed(owner, handle))) return unavailable;
    return {
      status: 'ready',
      check: 'execution-assertion',
      version: 1,
      response: binding.final,
      rows,
    };
  } catch {
    return unavailable;
  }
}
