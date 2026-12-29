/** A result rule can qualify the displayed answer. It cannot supply a search,
 * change membership or make an incomplete search complete. */
import { readDeclaredLedger } from '../../../semantics/coverage/recognize.js';
import {
  listsWithoutRecordOnly,
  normalizeCoverageList,
} from '../../../semantics/coverage/items.js';
import type { TurnCall } from '../../../integrity/negative-claim/types.js';
import { quoteGap } from '../../../integrity/negative-claim/statement.js';
import { policyInForce, runKeepsOut } from '../../../redaction/runRedaction.js';
import { negativeReturnSnapshot } from './overclaims.js';

/** An application-created declared ledger has not gone through native search composition. */
function emptyView(value: unknown) {
  const view = readDeclaredLedger(value);
  return view && Array.isArray(view.result) && view.result.length === 0 ? view : undefined;
}

/** Apply the normal coverage privacy rule to a newly supplied wrapper too. */
export function servedReplacement(value: unknown): unknown {
  const view = emptyView(value);
  if (!view) return value;
  const marker = listsWithoutRecordOnly(view.af_coverage);
  return marker === view.af_coverage ? value : { ...view, af_coverage: marker };
}

// A saved approval or error checkpoint can be resumed under a stricter policy.
// This display-only addition cannot bypass a mask on either its source or its copy.
// A replacement has no native coverage row index to which a partial grant can bind.
export function mayShowReplacementLimits(scope: object): boolean {
  const fields = policyInForce(scope)?.fields;
  return ![
    'coverageDeclared',
    'negativeClaimState',
    'history',
    'toolResults',
    'result',
    'af_coverage',
    'not_checked',
    'cannot_cover',
    'what',
    'applicationLimits',
    'notChecked',
    'cannotCover',
  ].some((key) => runKeepsOut(scope, key) || (fields?.[key]?.length ?? 0) > 0);
}

/** Read only a final structured empty view, after application rules, placement and
 * caps. Never scan text or walk into rows. Retain only the visible names, bound to
 * the same admitted call as the native statement. */
export function replacementLimits(
  scope: object,
  value: unknown,
  call: TurnCall,
): TurnCall['applicationLimits'] {
  if (call.emptiness !== 'declared-absent' || call.row?.composed !== 'local') return;
  try {
    const view = emptyView(value);
    if (
      !view ||
      !mayShowReplacementLimits(scope) ||
      Object.keys(view).some((key) => key !== 'result' && key !== 'af_coverage')
    )
      return;
    const { copy, keptOut } = negativeReturnSnapshot(scope, view);
    if (keptOut) return;
    const marker = copy.af_coverage;
    const unchecked = normalizeCoverageList('notChecked', marker.not_checked, false);
    const impossible = normalizeCoverageList('cannotCover', marker.cannot_cover, true);
    // Compare the actual printed names. Do not retain the unprinted tail of a
    // replacement label in the checkpoint. The renderer still quotes at use.
    const seen = new Set(call.row.gaps.map((gap) => quoteGap(gap.what)));
    const additional = (items: readonly { readonly what: string }[]) =>
      items.flatMap(({ what }) => {
        const label = quoteGap(what);
        if (label.length <= 2 || seen.has(label)) return [];
        seen.add(label);
        return [label.slice(1, -1)];
      });
    const cannotCover = additional(impossible);
    const notChecked = additional(unchecked);
    if (notChecked.length || cannotCover.length) return { notChecked, cannotCover };
  } catch {
    // An invalid replacement declaration contributes neither proof nor wording.
  }
  return;
}
