import { unitsOf } from '../../../../../../integrity/negative-claim/units.js';
import { MAX_EXECUTION_CLAIM_PROSE_CHARS } from './bounds.js';
import { plainBlocks } from './check.js';

/** These flags can only LOWER standing. The wording of a report cannot
 * establish the identity, count, result or completeness of a lookup. */
export interface OperationalGaps {
  readonly activity?: 'unverified';
  readonly absence?: 'unverified';
  readonly unavailable?: 'unverified';
}

const ATTEMPT =
  /^(?:i|we) (?:just )?(?:called|queried|retried|searched|looked up|attempted to (?:check|call|query))\s+\S/iu;
// 'Checked' can mean ordinary reasoning about the prompt. Only flag a
// self-report with an explicit execution context, count or outcome.
const CHECKED =
  /^(?:i|we) (?:just )?checked\s+.{1,160}\b(?:times?|once|twice|calls?|queries|service|api|tools?|timed out)\b/iu;
const TIMEOUT =
  /^(?:the |all )?(?:[\w.-]+ ){0,6}(?:service|requests?|calls?|lookups?|queries|checks?) (?:all )?timed out\b/iu;
const ABSENCE =
  /^(?:there (?:is|was|are|were) |(?:i|we) found )?no (?:[\w.-]+ ){0,6}(?:data|readings|measurements|samples|rows|records|results)(?=$|[.!]| (?:for|in|on|at|from|within|during|available|found|returned|recorded|were|was)\b)/iu;

/** A bounded warning for unbound operational prose. Host-declared fields and
 * receipts have their own judges. Neither an unrelated success nor a failed
 * lookup proves that a report of absence is true. Never retain prose here. */
export function operationalGaps(reply: string): OperationalGaps | undefined {
  if (reply.length > MAX_EXECUTION_CLAIM_PROSE_CHARS || !/\b(?:i|we|no|timed)\b/iu.test(reply))
    return undefined;
  const blocks = plainBlocks(reply);
  let index = 0;
  const gaps: { activity?: 'unverified'; absence?: 'unverified' } = {};
  for (const unit of unitsOf(reply).units) {
    while (index < blocks.length && blocks[index].end < unit.end) index++;
    const block = blocks[index];
    if (unit.fenced || block === undefined || unit.start < block.start) continue;
    const text = reply.slice(unit.start, unit.end).replace(/\s+/gu, ' ');
    if (text.endsWith('?')) continue;
    if (ATTEMPT.test(text) || CHECKED.test(text) || TIMEOUT.test(text))
      gaps.activity = 'unverified';
    if (ABSENCE.test(text)) gaps.absence = 'unverified';
    if (gaps.activity && gaps.absence) break;
  }
  return gaps.activity || gaps.absence ? gaps : undefined;
}

/** No part of free-form text authorizes another part. Preserve verified
 * typed answers on their own path and replace unbound prose as a whole. */
export function reviewOperationalAnswer(gaps: OperationalGaps, hasStandingLine: boolean): string {
  const intro = 'I could not verify this answer. Human judgment is required.';
  if (hasStandingLine || gaps.unavailable) return intro;
  const issues = [];
  if (gaps.activity) issues.push('the reported checks');
  if (gaps.absence) issues.push('the claim that no data was available');
  return `I could not verify ${issues.join(' or ')}. Human judgment is required.`;
}
