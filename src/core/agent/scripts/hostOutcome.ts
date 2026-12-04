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
