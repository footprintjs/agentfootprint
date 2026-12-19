import { copyJson } from '../../lib/boundedJson.js';
import { sha256Hex } from '../../lib/sha256.js';
import type { AnswerValidationReport } from '../types.js';

/** Read only an exact settled answer and its retained checks. The host must
 * authenticate their common origin, successful delivery and current grant. */
export function readDelivery(
  input: AnswerValidationReport | undefined,
  content: string | undefined,
) {
  if (!input || typeof content !== 'string' || content.length > 1024 * 1024) return;
  const report = copyJson(input, 1024 * 1024, true) as AnswerValidationReport;
  if (
    report.schemaAccepted !== true ||
    !['passed', 'failed', 'unverified'].includes(report.status) ||
    (report.mode !== 'observe' && report.mode !== 'enforce') ||
    !Array.isArray(report.checks) ||
    report.candidateDigest !== 'sha-256:' + sha256Hex(content)
  )
    return;
  const candidate: unknown = JSON.parse(content);
  if (candidate && typeof candidate === 'object' && !Array.isArray(candidate))
    return { report, candidate };
  return;
}
