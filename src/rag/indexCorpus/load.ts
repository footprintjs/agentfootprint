import type { TypedScope } from 'footprintjs';
import type { IndexCorpusConfig } from '../indexCorpus.js';
import { loadDocuments } from '../loadDocuments.js';
import type { IndexState } from './state.js';

export function loadStage(config: IndexCorpusConfig) {
  return async (scope: TypedScope<IndexState>) => {
    const { documents, failed, discovered } = await loadDocuments(config.source, {
      ...(config.loaders && { loaders: config.loaders }),
    });
    scope.discoveredCount = discovered;
    scope.documents = documents;
    scope.failed = failed;
  };
}
