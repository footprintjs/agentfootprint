import type { TypedScope } from 'footprintjs';
import {
  isRefused,
  periodArgumentOf as periodArgumentNamed,
  periodFactsOf as periodFactsDeclared,
  periodFormsOf as periodFormsDeclared,
  rulesOf,
} from '../../../../tools/declare.js';
import type { PeriodRow } from '../../../../semantics/coverage/period.js';
import type { PeriodFacts, PeriodForm } from '../../../../time/convert.js';
import type { ToolOf } from '../../arguments/resolve.js';
import { emitRow, type FindingsScope } from '../../findings/ledger.js';
import type { ResultsLayerDeps, ResultsLayerState } from '../../results/subflow.js';
import type { ResultsMountDeps } from '../resultsMountContract.js';

type ResultsStageModule = typeof import('../../results/subflow.js');

let resultsModule: Promise<ResultsStageModule> | undefined;

/** The results layer's stage bodies, loaded once per process on first use. */
export function loadResultsStages(): Promise<ResultsStageModule> {
  resultsModule ??= import('../../results/subflow.js');
  return resultsModule;
}

/** The ledger's emit half, one `findings.period` event per row, from inside the subflow. */
function emitPeriodRows(scope: TypedScope<ResultsLayerState>, rows: readonly PeriodRow[]): void {
  for (const row of rows) emitRow(scope as unknown as FindingsScope, row);
}

/**
 * The argument a tool's `ToolPeriod` names — read off the implementation that
 * answered the name, by the inputs layer's own reader (`tools/declare.ts` ·
 * `rulesOf`): a `ToolPeriod` is that layer's declaration, and this layer only
 * reads it. A tool whose rules cannot be read declares nothing here (its calls
 * were refused, never run).
 */
function periodArgumentOf(toolOf: ToolOf): (toolName: string) => string | undefined {
  return (toolName) => {
    const rules = rulesOf(toolOf(toolName));
    return rules === undefined || isRefused(rules) ? undefined : periodArgumentNamed(rules.period);
  };
}

/**
 * The facts a tool's `ToolPeriod` declares about its source (`retention`,
 * `granularity`, …) — read by the same reader, for the time layer's result
 * checks (step T8). A tool whose rules cannot be read declares none.
 */
function periodFactsOf(toolOf: ToolOf): (toolName: string) => PeriodFacts | undefined {
  return (toolName) => {
    const rules = rulesOf(toolOf(toolName));
    return rules === undefined || isRefused(rules) ? undefined : periodFactsDeclared(rules.period);
  };
}

/**
 * The forms a tool's `ToolPeriod` declares — read by the same reader, so the
 * result checks know whether a call SENT a look-back (§ 7.4, step T8).
 */
function periodFormsOf(toolOf: ToolOf): (toolName: string) => readonly PeriodForm[] | undefined {
  return (toolName) => {
    const rules = rulesOf(toolOf(toolName));
    return rules === undefined || isRefused(rules) ? undefined : periodFormsDeclared(rules.period);
  };
}

export function resultLayerFor(deps: ResultsMountDeps) {
  return (scope: object): ResultsLayerDeps => {
    const toolOf = deps.toolOfFor(scope);
    return {
      periodArgumentOf: periodArgumentOf(toolOf),
      periodFactsOf: periodFactsOf(toolOf),
      periodFormsOf: periodFormsOf(toolOf),
      emitRows: emitPeriodRows,
    };
  };
}

export type ResultLayerFor = ReturnType<typeof resultLayerFor>;
