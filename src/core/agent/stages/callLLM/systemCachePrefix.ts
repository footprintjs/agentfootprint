/**
 * callLLM/systemCachePrefix — the system breakpoint, from a piece position to
 * a length of the string the provider is handed.
 *
 * The cache decision places the `system` marker at the last piece of the
 * stable prefix of the COMMITTED pieces. The provider sees none of that: it
 * is handed one joined string. This is the one translation between the two —
 * `CacheMarker.prefixChars`, the length of the joined prefix — so an adapter
 * can send the prompt as two blocks with the boundary between them.
 *
 * Fail-closed: the request's pieces may differ from the committed ones (a
 * request-only projection can drop or rewrite one, request-only pieces are
 * appended). When the prefix cannot be found again piece for piece, or its
 * text does not open the final prompt, the system marker is left off — a
 * boundary in the wrong place would cache bytes the next call does not send.
 */
import type { CacheMarker } from '../../../../cache/types.js';
import {
  contributingPieces,
  joinSystemPrompt,
  type SystemPromptPiece,
} from '../../composeRequest.js';

/** What the translation reads of a system-prompt piece. */
export type NamedSystemPiece = SystemPromptPiece & {
  readonly source?: string;
  readonly sourceId?: string;
};

/**
 * The markers the request carries: the `system` marker gains `prefixChars`
 * when text follows its boundary, stays as it is when the prefix is the whole
 * prompt, and is dropped when its prefix cannot be located in `systemPrompt`.
 */
export function systemPrefixMarkers(
  markers: readonly CacheMarker[],
  committed: readonly NamedSystemPiece[],
  sent: readonly NamedSystemPiece[],
  systemPrompt: string,
): readonly CacheMarker[] {
  if (!markers.some((marker) => marker.field === 'system')) return markers;
  const before = contributingPieces(committed);
  const after = contributingPieces(sent);
  const out: CacheMarker[] = [];
  for (const marker of markers) {
    if (marker.field !== 'system') {
      out.push(marker);
      continue;
    }
    const end = marker.boundaryIndex + 1;
    const samePieces =
      end >= 1 &&
      end <= before.length &&
      end <= after.length &&
      before
        .slice(0, end)
        .every((p, i) => p.source === after[i]!.source && p.sourceId === after[i]!.sourceId);
    if (!samePieces) continue;
    const prefix = joinSystemPrompt(after.slice(0, end));
    if (!systemPrompt.startsWith(prefix)) continue;
    out.push(
      prefix.length === systemPrompt.length ? marker : { ...marker, prefixChars: prefix.length },
    );
  }
  return out;
}
