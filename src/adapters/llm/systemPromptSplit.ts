/**
 * The one rule for cutting a system prompt at a cache boundary, shared by the
 * breakpoint wires (Anthropic Messages, Bedrock Converse).
 *
 * `CacheMarker.prefixChars` says how much of the prompt is the cached prefix.
 * A wire can only place a cache boundary BETWEEN blocks, so the prompt is cut
 * there: the prefix block is exactly the stable bytes, and whatever joined it
 * to the rest (a blank line) opens the second block — so the prefix is the
 * same bytes on a call where nothing follows it.
 *
 * `undefined` means "do not cut": no length was given, it is not a position
 * strictly inside the text, or either part is blank (a wire refuses a blank
 * text block). The caller then marks the whole prompt, as it always did.
 */
export function splitSystemPrompt(
  text: string,
  prefixChars: number | undefined,
): readonly [prefix: string, rest: string] | undefined {
  if (prefixChars === undefined || !Number.isSafeInteger(prefixChars)) return undefined;
  if (prefixChars <= 0 || prefixChars >= text.length) return undefined;
  const prefix = text.slice(0, prefixChars);
  const rest = text.slice(prefixChars);
  return prefix.trim() === '' || rest.trim() === '' ? undefined : [prefix, rest];
}
