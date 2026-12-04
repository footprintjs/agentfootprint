/**
 * artifacts/naming — the ONE owner of the ref grammar.
 *
 * `art_` + 22 crypto-random base62 chars = 26 chars the model can speak
 * cheaply and copy reliably. The grammar lives in exactly one module (the
 * `branchSegment.ts` precedent upstream): mint here, recognize here, and
 * nowhere else — an adapter that parses refs with its own regex is a design
 * smell this header exists to refuse.
 *
 * NEVER content-addressed. The digest is metadata on {@link ArtifactMeta};
 * making content the key would collide two tenants' identical bytes into one
 * object (an isolation bug wearing a dedup win) and could never name two
 * generations of "the current dataset". Randomness comes from
 * `globalThis.crypto` — present in every supported Node and every browser —
 * so minting works wherever the in-memory adapter does.
 */

import type { ArtifactRef } from './types.js';

/** The prefix every minted ref carries. */
export const ARTIFACT_REF_PREFIX = 'art_';

/** Random chars after the prefix. 62^22 ≈ 2^131 — collision is not a case. */
const RANDOM_LENGTH = 22;

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** The full shape, anchored: `art_` + exactly 22 base62 chars. */
const POINTER_PREFIX = 'art_p1_';
const REF_GRAMMAR = `(?:${POINTER_PREFIX}|${ARTIFACT_REF_PREFIX})[A-Za-z0-9]{${RANDOM_LENGTH}}`;
const REF_PATTERN = new RegExp(`^${REF_GRAMMAR}$`);
// ECMAScript identifiers can continue with combining marks and join controls as well as letters.
const IDENTIFIER_CHAR = String.raw`[$\p{ID_Continue}\u200C\u200D]`;
const TEXT_REFS = new RegExp(`(?<!${IDENTIFIER_CHAR})${REF_GRAMMAR}(?!${IDENTIFIER_CHAR})`, 'gu');

/** Exact, whole reference tokens, as they appeared in delivered text. */
export function* artifactRefsInText(text: string): Iterable<string> {
  for (const match of text.matchAll(TEXT_REFS)) yield match[0];
}

/**
 * Mint a fresh, opaque, never-content-derived ref.
 *
 * Rejection sampling keeps the distribution uniform (256 % 62 ≠ 0, so a bare
 * modulo would bias the low end of the alphabet — cosmetically fine,
 * cryptographically sloppy, and cheap to do right).
 */
export function mintArtifactRef(pointer = false): ArtifactRef {
  const out: string[] = [];
  const bytes = new Uint8Array(RANDOM_LENGTH * 2);
  while (out.length < RANDOM_LENGTH) {
    globalThis.crypto.getRandomValues(bytes);
    for (const b of bytes) {
      // 248 = 4 * 62: the largest multiple of 62 below 256. Values at or
      // above it are re-drawn instead of folded onto the alphabet unevenly.
      if (b >= 248) continue;
      out.push(ALPHABET[b % ALPHABET.length]);
      if (out.length === RANDOM_LENGTH) break;
    }
  }
  return `${pointer ? POINTER_PREFIX : ARTIFACT_REF_PREFIX}${out.join('')}`;
}

/**
 * Is this string a well-formed artifact ref?
 *
 * Structural, total, and the ONLY recognizer. Adapters call it before any
 * ref touches a filesystem path or a SQL parameter: refs are minted so a
 * traversal payload cannot arrive by construction — and this asserts it
 * anyway, because "cannot happen" is a claim, not a defence.
 */
export function isArtifactRef(candidate: unknown): candidate is ArtifactRef {
  return typeof candidate === 'string' && REF_PATTERN.test(candidate);
}

export function isPointerRef(ref: unknown): ref is string {
  return isArtifactRef(ref) && ref.startsWith(POINTER_PREFIX);
}
