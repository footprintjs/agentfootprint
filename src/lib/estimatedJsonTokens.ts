/** Context ledger's rough estimate, rounded once per measured group of UTF-16 code units. */
export function estimatedJsonTokens(jsonChars: number): number {
  return Math.ceil(jsonChars / 4);
}
