/** Pass the computed markers through to the request builder. */
export function applyMarkers(): undefined {
  return undefined;
}

/** Clear the markers so the request is built unmodified this iteration. */
export function skipCaching(scope: unknown): void {
  (scope as { cacheMarkers: readonly unknown[] }).cacheMarkers = [];
}
