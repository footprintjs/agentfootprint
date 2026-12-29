import { sameName } from '../../../lib/normalize.js';
import { namesFacetOf } from '../../../semantics/coverage/among.js';
import { readAbsence } from '../../../semantics/coverage/recognize.js';
import type {
  ComposedCoverage,
  ComposedItem,
  CoverageGap,
} from '../../../semantics/coverage/composedCoverage.js';
import { hostFillsOf } from '../../../tools/hostFilled.js';
import type { Tool } from '../../../tools/tools.js';
import type { NegativeRuntimeCall } from './capture.js';

/** Bind a standalone among miss to the actual argument, never its looked-for prose. */
export function amongRow(
  call: NegativeRuntimeCall,
  value: unknown,
  handle: string,
  tool: Tool,
): ComposedCoverage | undefined {
  const absence = readAbsence(value);
  if (absence === undefined) return undefined;
  const names = namesFacetOf(absence);
  if (names === undefined) return undefined;
  const sent = call.arguments[names.argument];
  if (
    (typeof sent !== 'string' && typeof sent !== 'number') ||
    !sameName(String(sent), absence.looked_for)
  )
    return undefined;
  const fills = hostFillsOf(tool);
  const host: ComposedItem[] = Object.entries(fills?.identity ?? {}).map(
    ([argument, identity]) => ({
      what: argument,
      facet: 'filter',
      argument,
      value: { identity },
      from: 'host',
    }),
  );
  const gaps: CoverageGap[] = [...(absence.not_checked ?? []), ...(absence.cannot_cover ?? [])].map(
    (gap) => ({
      kind: gap.kind === 'scope' ? 'scope' : 'prose',
      what: gap.what,
      ...(gap.why !== undefined && { why: gap.why }),
      ...((gap as CoverageGap).bears !== undefined && { bears: (gap as CoverageGap).bears }),
    }),
  );
  return {
    kind: 'absence',
    toolName: call.toolName,
    toolCallId: call.toolCallId,
    iteration: call.batch,
    composed: tool.source === undefined ? 'local' : 'remote',
    resultId: call.resultId,
    handle,
    lookedFor: absence.looked_for,
    checked: [
      { what: names.source, facet: 'source', from: 'result' },
      {
        what: names.argument,
        facet: 'population',
        argument: names.argument,
        value: sent,
        from: 'call',
        quote: true,
      },
      { ...names, measuredAt: absence.provenance?.measured_at },
      ...host,
    ],
    notChecked: absence.not_checked ?? [],
    cannotCover: absence.cannot_cover ?? [],
    complete: false,
    gaps,
  };
}
