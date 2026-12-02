import type { TypedScope } from 'footprintjs';
import { splitDocuments } from '../splitDocuments.js';
import type { Splitter } from '../types.js';
import type { IndexState } from './state.js';

export function splitStage(splitter: Splitter, maxChunkChars: number) {
  return (scope: TypedScope<IndexState>) => {
    const chunks = splitDocuments(scope.documents ?? [], splitter);
    scope.chunks = chunks;
    scope.truncated = chunks
      .filter((c) => c.text.length > maxChunkChars)
      .map((c) => ({ id: c.id, chars: c.text.length }));
  };
}
