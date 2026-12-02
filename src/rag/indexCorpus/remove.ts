import type { TypedScope } from 'footprintjs';
import type { MemoryIdentity } from '../../memory/identity/index.js';
import type { IndexCorpusConfig } from '../indexCorpus.js';
import type { IndexState } from './state.js';

export function removeStage(config: IndexCorpusConfig, corpus: MemoryIdentity) {
  return async (scope: TypedScope<IndexState>) => {
    let removed = 0;
    for (const id of scope.toRemove ?? []) {
      await config.store.delete(corpus, id);
      removed += 1;
    }
    scope.removedCount = removed;
  };
}
