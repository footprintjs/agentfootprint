import type {
  Chunk,
  FailedDocument,
  IndexReport,
  LoadedDocument,
  TruncatedChunk,
} from '../types.js';

/** The chart's scope. Every field here is in the commit log. */
export interface IndexState {
  discoveredCount: number;
  documents: readonly LoadedDocument[];
  failed: readonly FailedDocument[];
  chunks: readonly Chunk[];
  toEmbed: readonly Chunk[];
  toSkip: readonly string[];
  toRemove: readonly string[];
  /** The queue of batches still to embed. Drained one window at a time. */
  pendingBatches: readonly (readonly Chunk[])[];
  /** The window being fanned out over — never longer than `maxConcurrentBatches`. */
  window: readonly (readonly Chunk[])[];
  batchResults: readonly ({ written?: number } | undefined)[];
  embeddedCount: number;
  removedCount: number;
  truncated: readonly TruncatedChunk[];
  report?: IndexReport;
  [key: string]: unknown;
}
