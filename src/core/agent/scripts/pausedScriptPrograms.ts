import { readCallOccurrenceKey, type CallOccurrenceKey } from '../../../lib/callOccurrence.js';
import type { HostScriptOutcome } from '../../../lib/scriptRecord.js';
import { retainedStateValue } from '../../../redaction/runRedaction.js';
import type { PauseState } from '../types/state/pause.js';
import { readHostScriptOutcome } from './hostOutcome.js';

type PausedScriptPrograms = NonNullable<PauseState['pausedScriptPrograms']>;

/** A trusted checkpoint may still carry raw values. Only adopt the exact
 * report retained under this leg's policy and belonging to the settling call. */
export function retainedPausedReport(
  scope: object,
  programs: PausedScriptPrograms | undefined,
  dispatch: number | undefined,
  callOccurrenceKey: CallOccurrenceKey | undefined,
): HostScriptOutcome | undefined {
  const report = programs?.hostReport;
  if (!report || !callOccurrenceKey || dispatch === undefined) return undefined;
  const retained = retainedStateValue(scope, 'pausedScriptPrograms', programs) as
    | PausedScriptPrograms
    | undefined;
  const kept = retained?.hostReport;
  if (!kept || report.dispatch !== dispatch || kept.dispatch !== dispatch) return undefined;
  const key = readCallOccurrenceKey({ callOccurrenceKey });
  if (
    typeof key !== 'string' ||
    readCallOccurrenceKey(report) !== key ||
    readCallOccurrenceKey(kept) !== key
  )
    return undefined;
  const original = readHostScriptOutcome(report.outcome);
  const outcome = readHostScriptOutcome(kept.outcome);
  return outcome?.status === original?.status &&
    (outcome?.status !== 'completed' ||
      (original?.status === 'completed' && outcome.exitCode === original.exitCode))
    ? outcome
    : undefined;
}

/** Retain the original program bytes even on a legacy or unreported call. */
export function pausedScriptPrograms(
  scope: object,
  proposed: unknown,
  submitted: unknown,
  dispatch: number,
  callOccurrenceKey: CallOccurrenceKey | undefined,
  outcome: HostScriptOutcome | undefined,
): PausedScriptPrograms {
  const programs = {
    ...(typeof proposed === 'string' && { proposed }),
    ...(typeof submitted === 'string' && { submitted }),
  };
  if (!outcome || !callOccurrenceKey) return programs;
  const withReport = { ...programs, hostReport: { dispatch, callOccurrenceKey, outcome } };
  return retainedPausedReport(scope, withReport, dispatch, callOccurrenceKey) === undefined
    ? programs
    : withReport;
}
