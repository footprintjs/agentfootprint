import type { TypedScope } from 'footprintjs';
import type {
  TimeClaimDecision,
  TimeClaimOccurrence,
  TimeClaimOptions,
  TimeClaimRange,
} from '../../../time/claim.js';
import {
  sameTimeClaimOccurrence,
  timeClaimLine,
  timeClaimRepair,
} from '../../../time/claimLine.js';
import type { PeriodFacts } from '../../../time/convert.js';
import { covers } from '../../../time/range.js';
import type { AgentState } from '../types.js';
import { identify, readEvidence, type ReadEvidence } from './timeClaim/evidence.js';
import {
  asynchronous,
  projectionOf,
  sampleRange,
  type TimeClaimReading,
} from './timeClaim/projection.js';

function allowed(options: TimeClaimOptions, call: TimeClaimOccurrence): boolean {
  try {
    const value = options.allowed(call, options);
    return !asynchronous(value) && value === true;
  } catch {
    return false;
  }
}

/** A proven contradiction is independent of another source being unknown. */
function verdict(
  { read, held, notHeld }: ReadEvidence,
  claimed: TimeClaimRange,
  needsSamples: boolean,
  samples?: TimeClaimRange,
): Pick<TimeClaimDecision, 'status' | 'reason'> {
  if (!covers(read, claimed)) return { status: 'overclaim', reason: 'read-too-short' };
  if (notHeld) return { status: 'overclaim', reason: 'not-held' };
  if (held && !covers(held, claimed)) return { status: 'overclaim', reason: 'partly-held' };
  if (samples && !covers(samples, claimed)) return { status: 'overclaim', reason: 'sample-gap' };
  if (!held) return { status: 'not-checked', reason: 'retention-unknown' };
  if (needsSamples && !samples) return { status: 'not-checked', reason: 'samples-unavailable' };
  return { status: 'supported', reason: 'scope-supported' };
}

function assess(
  scope: TypedScope<AgentState>,
  options: TimeClaimOptions,
  projection: TimeClaimReading,
  previous?: TimeClaimDecision,
  facts?: PeriodFacts,
): TimeClaimDecision {
  const { id } = options;
  const unknown = (reason: string): TimeClaimDecision => ({ id, status: 'not-checked', reason });
  const identity = identify(scope, options.tool);
  if (typeof identity === 'string') return unknown(identity);
  const { occurrence } = identity;
  if (!allowed(options, occurrence)) return unknown('permission-denied');
  const evidence = readEvidence(scope, identity, facts);
  if (typeof evidence === 'string') return { ...unknown(evidence), ...occurrence };
  const { asked, read, held } = evidence;
  const base = { id, ...occurrence, asked, read, ...(held && { held }) };
  if ('reason' in projection) return { ...base, status: 'not-checked', reason: projection.reason };
  const { claimed } = projection;
  let samples: TimeClaimRange | undefined;
  if (options.samples && !evidence.incomplete) {
    try {
      // A retry changes the proposed answer, not the sample evidence.
      const prior = previous && sameTimeClaimOccurrence(previous, base);
      samples = sampleRange(prior ? previous.samples : options.samples(occurrence, options));
    } catch {
      samples = undefined;
    }
    if (!allowed(options, occurrence)) return unknown('permission-denied');
  }
  return {
    ...base,
    claimed,
    ...(samples && { samples }),
    ...verdict(evidence, claimed, evidence.incomplete || !!options.samples, samples),
  };
}

/** Called by the existing evidence decision on each draft. Never starts a read or a model turn. */
export function checkTimeClaim(
  scope: TypedScope<AgentState>,
  options: TimeClaimOptions,
  answer: string,
  previous?: TimeClaimDecision,
  facts?: PeriodFacts,
): { decision: TimeClaimDecision; duration?: { start: number; end: number } } {
  const projection = projectionOf(options, answer);
  let result: TimeClaimDecision;
  try {
    result = assess(scope, options, projection, previous, facts);
  } catch {
    result = { id: options.id, status: 'not-checked', reason: 'evidence-unavailable' };
  }
  const line = timeClaimLine(result);
  const repair = previous && timeClaimRepair(previous, result);
  return {
    decision: { ...result, ...(line && { line }), ...(repair && { repair }) },
    ...('duration' in projection && projection.duration && { duration: projection.duration }),
  };
}
