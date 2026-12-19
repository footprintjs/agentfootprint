import { isPlaceholder } from '../../redaction/marker.js';
import { knownScope } from '../../answer-validation/scope/read.js';
import type { AnswerValidationReport } from '../../answer-validation/types.js';
import {
  renderAuthorizedScalar,
  type RequestedFactDisplay,
} from '../../answer-validation/explanation/scalar.js';

/** With no requested-fact list, show only an explicitly authorized set of
 * scalar results for which the existing STAND scope covers the entire object. */
export function checkedValues(
  content: string,
  report: AnswerValidationReport,
  authorize: (key: string) => RequestedFactDisplay | undefined,
) {
  if (!report.candidateDigest || content.length > 1048576 || report.notApplicable !== 0) return;
  const { scope } = knownScope(report, report.candidateDigest);
  if (!scope?.fields.length || report.checks.some((row) => !row.id || isPlaceholder(row.id)))
    return;
  const value: unknown = JSON.parse(content);
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).length !== scope.fields.length
  )
    return;
  const parts: string[] = [];
  for (const { field, checkIndexes } of scope.fields) {
    const item = Object.getOwnPropertyDescriptor(value, field)?.value as unknown;
    // A freshness or shape check at the same path cannot replace a masked
    // observation or its comparison outcome.
    const [reading, duplicate] = report.checks.filter((row) => row.id === field + ':observation@1');
    if (duplicate || (reading && !checkIndexes.some((i) => report.checks[i] === reading))) return;
    if (
      !reading &&
      checkIndexes.some((i) => report.checks[i].id === 'age.' + field + ':freshness@1')
    )
      return;
    const result = renderAuthorizedScalar(field, item, authorize(field), reading);
    if (!result?.valueShown) return;
    parts.push(result.text);
  }
  return parts.join(' · ');
}
