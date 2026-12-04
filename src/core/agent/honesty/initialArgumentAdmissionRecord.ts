import type { TypedScope } from 'footprintjs';
import { ownData } from '../../../lib/boundedJson.js';
import { callOccurrenceField, type CallOccurrenceKey } from '../../../lib/callOccurrence.js';
import { nativeRuntimeStageId, retainedStateValue } from '../../../redaction/runRedaction.js';
import type { InitialArgumentAdmission } from '../../../tools/initialArgumentConstraint.js';
import type { AgentState } from '../types.js';

const KEY = 'initialArgumentAdmission';
const MAX_CHECKS = 64;

export type InitialArgumentRefusal =
  | 'unsupported-route'
  | 'identity-unavailable'
  | 'invalid-arguments'
  | 'pre-entry-refused'
  | 'permission'
  | 'source-unavailable'
  | 'not-in-set'
  | 'record-withheld'
  | 'identity-changed'
  | 'binding-changed'
  | 'ack-missing'
  | 'resumed-call';

type Admitted = Pick<
  InitialArgumentAdmission,
  'sourceId' | 'argument' | 'value' | 'revision' | 'allowed'
> & {
  readonly status: 'admitted';
  readonly digest: string;
};

type Refused = {
  readonly status: 'refused';
  readonly reason: InitialArgumentRefusal;
  readonly sourceId?: string;
  readonly revision?: string;
};

type Membership = Pick<InitialArgumentAdmission, 'sourceId' | 'argument' | 'value' | 'revision'> & {
  readonly digest: string;
} & (
    | { readonly status: 'admitted'; readonly member: true }
    | { readonly status: 'refused'; readonly reason: 'not-in-set'; readonly member: false }
  );

type Row = (Admitted | Refused | Membership) & {
  readonly runId: string;
  readonly runtimeStageId: string;
  readonly callOccurrenceKey: CallOccurrenceKey;
};

export interface InitialArgumentAdmissionRecord {
  readonly rows: readonly Row[];
  readonly partial?: true;
}

function retainRow(scope: object, row: Row): Row | undefined {
  const served = retainedStateValue(scope, KEY, row);
  if (JSON.stringify(served) === JSON.stringify(row)) return row;
  if (row.status === 'admitted' || 'member' in row || served === null || typeof served !== 'object')
    return undefined;
  const { sourceId, revision, ...addressedReason } = row;
  const fields = ownData(served);
  const projected = {
    ...addressedReason,
    ...(sourceId !== undefined && fields.sourceId === sourceId && { sourceId }),
    ...(revision !== undefined && fields.revision === revision && { revision }),
  };
  return JSON.stringify(retainedStateValue(scope, KEY, projected)) === JSON.stringify(projected)
    ? projected
    : undefined;
}

export function recordInitialArgumentCheck(
  scope: TypedScope<AgentState>,
  runId: string | undefined,
  occurrence: CallOccurrenceKey | undefined,
  check: Admitted | Refused | Membership,
): void {
  const runtimeStageId = nativeRuntimeStageId(scope);
  const { callOccurrenceKey } = callOccurrenceField(occurrence);
  if (!runId || runtimeStageId === undefined || callOccurrenceKey === undefined) return;
  const row = retainRow(scope, { ...check, runId, runtimeStageId, callOccurrenceKey });
  if (row === undefined) return;
  const prior = scope.$getValue(KEY) as InitialArgumentAdmissionRecord | undefined;
  if (prior?.partial === true) return;
  const rows = prior?.rows ?? [];
  scope.initialArgumentAdmission =
    rows.length < MAX_CHECKS ? { rows: [...rows, row] } : { rows, partial: true };
}
