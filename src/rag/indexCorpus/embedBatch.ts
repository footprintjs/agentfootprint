import { flowChart } from 'footprintjs';
import { emitEmbedding } from '../../memory/embedding/emitEmbedding.js';
import type { MemoryEntry } from '../../memory/entry/index.js';
import type { MemoryIdentity } from '../../memory/identity/index.js';
import type { IndexCorpusConfig } from '../indexCorpus.js';
import type { Chunk } from '../types.js';

export function embedBatchChart(
  config: IndexCorpusConfig,
  corpus: MemoryIdentity,
  embedderId: string,
  attempts: number,
  batch: readonly Chunk[],
  index: number,
) {
  return (
    flowChart<{ item: readonly Chunk[]; index: number; written: number }>(
      `Embed batch ${index + 1}`,
      async (scope) => {
        const batchChunks = (scope.item ?? batch) as readonly Chunk[];
        if (batchChunks.length === 0) {
          scope.written = 0;
          return;
        }
        const texts = batchChunks.map((c) => c.text);
        const startedEmbedAt = Date.now();
        const vectors = config.embedder.embedBatch
          ? await config.embedder.embedBatch({ texts })
          : await Promise.all(texts.map((text) => config.embedder.embed({ text })));

        emitEmbedding(scope as never, {
          model: embedderId,
          provider: 'custom',
          inputKind: 'document',
          dimension: config.embedder.dimensions,
          count: vectors.length,
          durationMs: Date.now() - startedEmbedAt,
        });

        const now = Date.now();
        const entries: MemoryEntry<Chunk>[] = batchChunks.map((c, i) => ({
          id: c.id,
          value: c,
          version: 1,
          createdAt: now,
          updatedAt: now,
          lastAccessedAt: now,
          accessCount: 0,
          ...(vectors[i] && { embedding: [...(vectors[i] as number[])] }),
          embeddingModel: embedderId,
        }));
        // Submit one store write per batch. A fresh run can reuse rows the
        // store retained with matching content and embedder fingerprints.
        await config.store.putMany(corpus, entries);
        scope.written = entries.length;
      },
      `embed-batch-${index}`,
      { description: `Embed + store ${batch.length} chunks` },
    )
      // Declared, not hand-rolled: every attempt is in the record.
      .retry({
        attempts,
        backoffMs: (n) => Math.min(8000, 250 * 2 ** (n - 1)),
      })
      .build()
  );
}
