import type { TypedScope } from 'footprintjs';
import { readCallOccurrenceKey } from '../../../../lib/callOccurrence.js';
import type { PeriodRow } from '../../../../semantics/coverage/period.js';
import { periodVerdict } from '../../../../semantics/coverage/period.js';
import type { TimeClaimOccurrence, TimeClaimRange } from '../../../../time/claim.js';
import { isTimeClaimCallId } from '../../../../time/claimLine.js';
import { declaredRange } from '../../../../time/check.js';
import { FACT_UNITS, type PeriodFacts } from '../../../../time/convert.js';
import { isTimeRange, sameRange, stepMsOf } from '../../../../time/range.js';
import { callWindowOfCall, clockOf, type CallRow } from '../../../../time/rows.js';
import { readToolSettlements } from '../../recordedCalls.js';
import type { AgentState } from '../../types.js';
import { sameServedPeriod } from './served.js';

type Scope = TypedScope<AgentState>;

export interface ReadEvidence {
  readonly asked: TimeClaimRange;
  readonly read: TimeClaimRange;
  readonly held?: TimeClaimRange;
  readonly notHeld: boolean;
  readonly incomplete: boolean;
}

/** Use the native dispatch address, independent of the provider's potentially repeated id. */
export function identify(scope: Scope, tool: string) {
  const ledger = scope.$getValue('findingsLedger') as AgentState['findingsLedger'];
  const turn = scope.turnNumber as number;
  if (!ledger || clockOf(ledger)?.turn !== turn) return 'request-unavailable';
  const calls = ledger.filter(
    (row): row is CallRow => row.kind === 'call' && row.turn === turn && row.toolName === tool,
  );
  if (calls.length > 1) return 'ambiguous-call';
  const call = calls[0];
  if (!call || !isTimeClaimCallId(call.toolCallId)) return 'call-unavailable';
  const key = readCallOccurrenceKey(call);
  if (!call.callOccurrenceKey || !key) return 'call-unavailable';
  const occurrence: TimeClaimOccurrence = Object.freeze({
    toolCallId: call.toolCallId,
    callOccurrenceKey: Object.freeze([...call.callOccurrenceKey] as const),
  });
  return { ledger, call, key, occurrence };
}

type Identity = Exclude<ReturnType<typeof identify>, string>;

/** Only a successful native settlement can contribute the original tool declaration. */
export function readEvidence(
  scope: Scope,
  { ledger, call, key }: Identity,
  facts?: PeriodFacts,
): ReadEvidence | string {
  const settlements = readToolSettlements(
    scope.$getValue('settledToolCalls'),
    scope.settledToolCallsComplete,
  );
  const fact = settlements?.byKey.get(key)?.fact;
  if (
    !settlements?.complete ||
    fact?.execution !== 'returned' ||
    fact.delivery !== 'native' ||
    fact.outcome !== undefined ||
    fact.reportedStatus === 'pending'
  )
    return 'read-unavailable';

  const periods = ledger.filter(
    (row): row is PeriodRow =>
      row.kind === 'period' &&
      row.turn === call.turn &&
      row.iteration === call.iteration &&
      row.toolName === call.toolName &&
      row.toolCallId === call.toolCallId &&
      readCallOccurrenceKey(row) === key,
  );
  const [period] = periods;
  if (periods.length > 1) return 'ambiguous-period';
  if (!period?.argument || period.verdict === 'undeclared') return 'period-undeclared';
  const window = callWindowOfCall(
    ledger,
    call.toolCallId,
    call.turn,
    (row) =>
      row.toolName === call.toolName &&
      row.iteration === call.iteration &&
      readCallOccurrenceKey(row) === key,
  );
  const person = window?.person;
  if (!person || (person.source !== 'answered' && person.source !== 'control'))
    return 'request-unavailable';
  const asked = { from: person.from, to: person.to };
  if (!isTimeRange(asked)) return 'request-unavailable';

  const rows = (scope.$getValue('coverageDeclared') as AgentState['coverageDeclared']) ?? [];
  const related = rows.filter(
    (row) =>
      row.iteration === call.iteration &&
      row.toolName === call.toolName &&
      row.toolCallId === call.toolCallId &&
      readCallOccurrenceKey(row) === key,
  );
  const matches = related.filter((row) => row.period !== undefined);
  if (matches.length > 1) return 'ambiguous-period';
  const declaration = matches[0]?.period;
  if (!declaration) return 'period-undeclared';
  if (
    periodVerdict(declaration) !== period.verdict ||
    !sameServedPeriod(scope, call, key, declaration)
  )
    return 'evidence-unavailable';

  const step = stepMsOf(facts?.granularity, FACT_UNITS);
  const endpoint = person.endpoint ? asked.to : undefined;
  const read = declaredRange(declaration.queried, step, endpoint);
  const differs = period.differs;
  if (
    differs &&
    (differs.source !== 'declared' ||
      differs.read.length !== 1 ||
      !sameRange(differs.read[0], read) ||
      !sameRange(differs.asked, asked))
  )
    return 'evidence-unavailable';
  const held =
    declaration.held === 'unknown' ? undefined : declaredRange(declaration.held, step, endpoint);
  const incomplete =
    fact.empty !== undefined ||
    fact.gap === true ||
    fact.reportedStatus === 'partial' ||
    related.some(
      (row) =>
        row.kind === 'absence' ||
        row.notChecked.length > 0 ||
        row.cannotCover.length > 0 ||
        !!row.inProgress?.length,
    );
  return { asked, read, ...(held && { held }), notHeld: period.verdict === 'not-held', incomplete };
}
