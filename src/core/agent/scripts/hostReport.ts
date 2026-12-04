import { readHostScriptOutcome } from './hostOutcome.js';
import type { ToolExecutionContext } from '../../../tools/tools.js';
import type { HostScriptOutcome } from '../../../lib/scriptRecord.js';
import { CODE_RUN_SLOT, type CodeRunSlot } from '../../codeRunnerTool.js';

// A distinct cell from the native runner facts. The enclosing slot already
// follows the dispatch through wrappers and module formats. The reporter is
// closed synchronously at settlement, before waiting for composed calls.
const HOST_REPORT: unique symbol = Symbol.for('agentfootprint.tools.hostScriptReport');
interface ReportCell {
  readonly isEnded: () => boolean;
  outcome?: HostScriptOutcome;
}
type ReportSlot = CodeRunSlot & { [HOST_REPORT]?: ReportCell };

export function openHostReport(slot: ReportSlot, owner: { readonly ended: boolean }): void {
  slot[HOST_REPORT] = { isEnded: () => owner.ended };
}

export function takeHostReport(slot: ReportSlot): HostScriptOutcome | undefined {
  const report = slot[HOST_REPORT]?.outcome;
  delete slot[HOST_REPORT];
  return readHostScriptOutcome(report);
}

/**
 * Report what the host's runner said during this script call. The first valid
 * report is attached separately from the framework's execution evidence.
 * Returns false outside an active recorded script call, or for a second or
 * invalid report. A service error leaves the program's outcome unknown.
 */
export function reportScriptOutcome(
  ctx: ToolExecutionContext,
  outcome: HostScriptOutcome,
): boolean {
  const slot = (ctx as { readonly [CODE_RUN_SLOT]?: ReportSlot })[CODE_RUN_SLOT];
  const cell = slot?.[HOST_REPORT];
  if (!cell || cell.isEnded() || cell.outcome !== undefined) return false;
  const report = readHostScriptOutcome(outcome);
  if (report === undefined || cell.isEnded() || cell.outcome !== undefined) return false;
  cell.outcome = report;
  return true;
}
