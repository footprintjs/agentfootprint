import type { TypedScope } from 'footprintjs';
import {
  truncationWarning,
  type resolveChunkCeiling,
} from '../../memory/embedding/inputCeiling.js';
import type { Splitter } from '../types.js';
import type { IndexState } from './state.js';

export function reportStage(
  fingerprint: string,
  splitter: Splitter,
  startedAt: number,
  ceiling: ReturnType<typeof resolveChunkCeiling>,
  embedderId: string,
) {
  return (scope: TypedScope<IndexState>) => {
    // The report is a COMMIT, not just a return value. A later reader
    // asks the trace what this run did; nothing had to be saved.
    const truncated = scope.truncated ?? [];
    scope.report = {
      discovered: scope.discoveredCount ?? 0,
      loaded: (scope.documents ?? []).length,
      chunks: (scope.chunks ?? []).length,
      embedded: scope.embeddedCount ?? 0,
      skipped: (scope.toSkip ?? []).length,
      removed: scope.removedCount ?? 0,
      failed: scope.failed ?? [],
      truncated,
      truncatedCount: truncated.length,
      embedderFingerprint: fingerprint,
      splitter: splitter.name,
      elapsedMs: Date.now() - startedAt,
    };

    // Said OUT LOUD, once, at the end of the run — because an invisible
    // failure is indistinguishable from success. The list has been in
    // the report since 8.10.0 and nobody reads a report that says
    // everything went fine; the corpus that is quietly missing a
    // paragraph is discovered months later as "the model does not know
    // that". One line, at the one moment the count is final.
    if (truncated.length > 0) {
      console.warn(
        truncationWarning({
          caller: 'indexCorpus',
          count: truncated.length,
          total: (scope.chunks ?? []).length,
          noun: 'chunk',
          ceiling,
          embedderId,
          idsIn: "the returned report's `truncated` list",
        }),
      );
    }
  };
}
