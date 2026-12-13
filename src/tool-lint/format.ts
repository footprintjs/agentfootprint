/**
 * formatToolCatalogReport — human-readable rendering of a lint report.
 *
 * Pattern: pure presenter. One report → one string; used verbatim by the
 *          CLI (`agentfootprint-lint-tools`) and the examples so output
 *          stays byte-identical across surfaces.
 * Role:    `src/tool-lint/` leaf. No I/O.
 */

import type { ToolCatalogReport } from './types.js';

export interface FormatReportOptions {
  /** How many ranked pairs to show in the relative-ordering section.
   *  Default 10. 0 hides the section. */
  readonly topPairs?: number;
  /** How many WATCH pairs to print before eliding the rest (the report
   *  object always carries all of them). Default 10. */
  readonly maxWatch?: number;
}

export function formatToolCatalogReport(
  report: ToolCatalogReport,
  options: FormatReportOptions = {},
): string {
  const topPairs = options.topPairs ?? 10;
  const maxWatch = options.maxWatch ?? 10;
  const lines: string[] = [];
  const { similarity, structural, summary } = report;

  lines.push(
    `tool-catalog lint — ${report.toolCount} tools · ` +
      `${summary.confusable} confusable · ${summary.watch} watch · ` +
      `${summary.errors} errors · ${summary.warnings} warnings`,
  );

  const legacy = similarity.calibration === undefined || similarity.gate === undefined;
  if (similarity.analyzed) {
    lines.push(
      '',
      legacy
        ? 'similarity (calibration and gate not recorded)'
        : `similarity calibration ${similarity.calibration} · gate ${similarity.gate}`,
    );
    const { confusabilityThreshold, watchBand } = similarity.thresholds;
    if (similarity.gate === 'advisory') {
      lines.push('  ranked pairs only, no threshold applied');
    } else if (Number.isFinite(confusabilityThreshold) && Number.isFinite(watchBand)) {
      lines.push(`confusability (threshold ${confusabilityThreshold}, watch band ${watchBand}):`);
    }
    if (
      similarity.gate === 'threshold' &&
      similarity.confusable.length === 0 &&
      similarity.watch.length === 0
    ) {
      lines.push('  no pairs at or near the threshold');
    }
    for (const pair of similarity.confusable) {
      lines.push(`  ✗ CONFUSABLE ${pair.similarity.toFixed(4)}  ${pair.a} <> ${pair.b}`);
      lines.push(`      hint: ${pair.hint}`);
    }
    for (const pair of similarity.watch.slice(0, maxWatch)) {
      lines.push(`  ~ watch      ${pair.similarity.toFixed(4)}  ${pair.a} <> ${pair.b}`);
      lines.push(`      hint: ${pair.hint}`);
    }
    if (similarity.watch.length > maxWatch) {
      lines.push(
        `  … and ${
          similarity.watch.length - maxWatch
        } more watch pairs (see report.similarity.watch)`,
      );
    }
    if (topPairs > 0 && similarity.ranked.length > 0) {
      lines.push('', `  most-similar pairs (relative ordering — top ${topPairs}):`);
      for (const pair of similarity.ranked.slice(0, topPairs)) {
        lines.push(`    ${pair.similarity.toFixed(4)}  ${pair.a} <> ${pair.b}`);
      }
    }
  } else if (legacy) {
    lines.push('', 'confusability: skipped (reason not recorded)');
  } else {
    lines.push(
      '',
      similarity.calibration === 'none'
        ? 'confusability: skipped (no embedder supplied — structural rules only)'
        : `confusability: skipped (fewer than two distinct tools, calibration ${similarity.calibration}, gate off)`,
    );
  }

  if (structural.length > 0) {
    lines.push('', 'structural findings:');
    for (const finding of structural) {
      const where = finding.param ? `${finding.tool}.${finding.param}` : finding.tool;
      const mark = finding.severity === 'error' ? '✗' : '~';
      lines.push(`  ${mark} ${finding.severity.padEnd(5)} [${finding.rule}] ${where}`);
      lines.push(`      ${finding.message}`);
      if (finding.suggestion) lines.push(`      suggest: ${finding.suggestion}`);
    }
  } else {
    lines.push('', 'structural findings: none');
  }

  lines.push('', report.ok ? 'RESULT: ok' : 'RESULT: FAIL');
  return lines.join('\n');
}
