import type { HostScriptOutcome } from '../../../lib/scriptRecord.js';

/** Read only the supported facts, detaching them from the caller or saved JSON. */
export function readHostScriptOutcome(value: unknown): HostScriptOutcome | undefined {
  if (value === null || typeof value !== 'object') return undefined;
  if (Array.isArray(value)) return undefined;
  const status = Object.getOwnPropertyDescriptor(value, 'status')?.value;
  const exit = Object.getOwnPropertyDescriptor(value, 'exitCode');
  if (
    status === 'completed' &&
    Number.isSafeInteger(exit?.value) &&
    Object.keys(value).length === 2
  )
    return { status, exitCode: exit?.value as number };
  if (
    (status === 'failed' || status === 'service-error') &&
    exit === undefined &&
    Object.keys(value).length === 1
  )
    return { status };
  return undefined;
}

/** Only the host's attribution is expressed here. */
export function hostReportWords(report: HostScriptOutcome): string {
  if (report.status === 'completed')
    return `Host runner reported completion, exit ${report.exitCode}.`;
  if (report.status === 'failed') return 'Host runner reported failure without an exit code.';
  return 'Host runner reported a service error. Program outcome unknown.';
}

/**
 * The host's report in place of the library's own `returned` label: the tool
 * returned and the library holds no runner OUTCOME (no facts were filed, or
 * the facts filed report none), so the host's statement is the only word on
 * how the program ended. One clause keeps the settlement, names the host as
 * the source of the outcome and says the library recorded none of its own,
 * never "not confirmed" beside "completed".
 */
export function hostReportClause(report: HostScriptOutcome): string {
  const said =
    report.status === 'completed'
      ? `reported completion, exit ${report.exitCode}`
      : report.status === 'failed'
      ? 'reported failure without an exit code'
      : 'reported a service error; program outcome unknown';
  return `tool call returned; the host runner ${said}; the library recorded no outcome of its own`;
}
