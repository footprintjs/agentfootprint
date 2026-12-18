import type { TypedScope } from 'footprintjs';
import { structured } from '../../../../answer-validation/verification/fields/projection.js';
import { readCallOccurrenceKey } from '../../../../lib/callOccurrence.js';
import { matchesPreparedData } from '../../../../lib/matchesPreparedData.js';
import { toolBytesOf } from '../../../../lib/toolBytes.js';
import {
  readPeriod,
  unservedPeriod,
  type DeclaredPeriod,
} from '../../../../semantics/coverage/period.js';
import { COVERAGE_MARKER } from '../../../../semantics/coverage/recognize.js';
import { readCoverageResult } from '../../../../semantics/coverage/read.js';
import type { CallRow } from '../../../../time/rows.js';
import { servedTimePositions } from '../timeClaimServing.js';
import type { AgentState } from '../../types.js';

/** Same compact, bounded JSON reader as served tool-field checks. Semantic
 * envelopes put the period directly on the projection the model receives. */
function projectionOf(body: string): DeclaredPeriod | undefined {
  const value = structured(body);
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  // A coverage marker and a second top-level period are competing declarations.
  if (COVERAGE_MARKER in value && 'period' in value) return;
  const envelope = readCoverageResult(value);
  if (envelope) {
    const declarations = envelope.declared.filter((row) => row.period !== undefined);
    if (declarations.length !== 1) return;
    return declarations[0].period;
  }
  if (!('period' in value)) return;
  // A semantic projection can lose its data in place even when its period
  // survives. A clarification or a note alone never establishes a reading.
  const data = value as Record<string, unknown>;
  if (![data.series, data.facts, data.edges].some((rows) => Array.isArray(rows) && rows.length > 0))
    return;
  return readPeriod(unservedPeriod(value.period)).period;
}

/** Require the original declaration to survive the hook chain and the request
 * projection. The answering request attests whole history positions, not IDs. */
export function sameServedPeriod(
  scope: TypedScope<AgentState>,
  call: CallRow,
  key: string,
  original: DeclaredPeriod,
): boolean {
  const history = scope.$getValue('history') as AgentState['history'];
  const grouped = scope.$getValue('timeClaimPositions') as AgentState['timeClaimPositions'];
  const positions =
    grouped ??
    servedTimePositions({
      history,
      sourceLinkConsumer: scope.$getValue('sourceLinkConsumer') as AgentState['sourceLinkConsumer'],
      sourceLinkServedRows: scope.$getValue(
        'sourceLinkServedRows',
      ) as AgentState['sourceLinkServedRows'],
    });
  const matches = positions.filter(
    (index) => history?.[index] && readCallOccurrenceKey(history[index]) === key,
  );
  if (matches.length !== 1) return false;
  const message = history[matches[0]];
  if (
    message?.role !== 'tool' ||
    message.toolName !== call.toolName ||
    message.toolCallId !== call.toolCallId ||
    message.notDispatched ||
    message.outcome ||
    message.toolResultOrigin ||
    message.toolResultDisposition === 'withheld' ||
    message.toolResultDisposition === 'rewritten' ||
    (message.toolResultExecution !== undefined && message.toolResultExecution !== 'returned')
  )
    return false;
  const body = toolBytesOf(message);
  return typeof body === 'string' && matchesPreparedData(original, projectionOf(body));
}
