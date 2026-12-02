import type { TypedScope } from 'footprintjs';
import { decide } from 'footprintjs';
import type { MemoryIdentity } from '../../memory/identity/index.js';
import type { IndexCorpusConfig } from '../indexCorpus.js';
import type { Chunk } from '../types.js';
import type { IndexState } from './state.js';

export function planStage(
  config: IndexCorpusConfig,
  corpus: MemoryIdentity,
  fingerprint: string,
  batchSize: number,
  removeMissing: boolean,
) {
  return async (scope: TypedScope<IndexState>) => {
    const chunks = scope.chunks ?? [];
    const wanted = new Map(chunks.map((c) => [c.id, c]));

    // What is already there, and is it still current? Two predicates,
    // both recorded: same content, same embedding space.
    const toEmbed: Chunk[] = [];
    const toSkip: string[] = [];
    for (const chunk of chunks) {
      const existing = await config.store.get<{ contentHash?: string }>(corpus, chunk.id);
      const storedHash = existing?.value?.contentHash;
      const storedFingerprint =
        existing?.embeddingModel === undefined
          ? undefined
          : `${existing.embeddingModel}@${(existing.embedding ?? []).length}`;
      const sameContent = storedHash === chunk.contentHash;
      const sameEmbedder = storedFingerprint === fingerprint;
      if (existing && sameContent && sameEmbedder) toSkip.push(chunk.id);
      else toEmbed.push(chunk);
    }

    // Chunks in the index whose document is no longer in the source, or
    // which this document no longer produces (it got shorter).
    const toRemove: string[] = [];
    if (removeMissing) {
      const liveDocs = new Set((scope.documents ?? []).map((d) => d.uri));
      let cursor: string | undefined;
      do {
        const page = await config.store.list<{ docUri?: string }>(corpus, {
          limit: 500,
          ...(cursor !== undefined && { cursor }),
        });
        for (const entry of page.entries) {
          if (wanted.has(entry.id)) continue;
          const docUri = entry.value?.docUri;
          // Only ever remove chunks of documents this run actually saw
          // the source for. A namespace shared with something else is
          // not ours to prune.
          if (docUri !== undefined && liveDocs.has(docUri)) toRemove.push(entry.id);
          else if (docUri !== undefined && isFromThisCorpus(docUri, scope)) {
            toRemove.push(entry.id);
          }
        }
        cursor = page.cursor;
      } while (cursor !== undefined);
    }

    scope.toEmbed = toEmbed;
    scope.toSkip = toSkip;
    scope.toRemove = toRemove;
    scope.pendingBatches = chunk(toEmbed, batchSize);
    scope.embeddedCount = 0;

    return decide(
      scope,
      [
        {
          when: (s) => (s.toEmbed ?? []).length === 0 && (s.toRemove ?? []).length === 0,
          then: 'nothing-to-do',
          label: 'every chunk is already indexed with this embedder, and nothing was removed',
        },
        {
          when: (s) => (s.toSkip ?? []).length > 0,
          then: 'incremental',
          label: 'some chunks are unchanged — same content hash, same embedder fingerprint',
        },
      ],
      'full-index',
    );
  };
}

/** Was this document uri produced by the source this run walked? */
function isFromThisCorpus(docUri: string, scope: TypedScope<IndexState>): boolean {
  // A chunk whose document was in the index and is NOT in this run's document
  // list came from a document that disappeared — provided this run walked the
  // same source. `documents` empty means the source turned up nothing, and
  // pruning the whole namespace on an empty walk is how a typo in a path
  // deletes a corpus, so it does not.
  return (scope.documents ?? []).length > 0 && !docUri.startsWith('\u0000');
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push([...items.slice(i, i + size)]);
  return out;
}
