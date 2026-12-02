import { mockEmbedder } from '../dist/esm/memory/embedding/mockEmbedder.js';
import { semanticPipeline } from '../dist/esm/memory/pipeline/semantic.js';
import { InMemoryStore } from '../dist/esm/memory/store/InMemoryStore.js';
import { writeWalkerGuide } from './lib/write-walker-guide.mjs';

const { read } = semanticPipeline({ store: new InMemoryStore(), embedder: mockEmbedder() });

writeWalkerGuide(new URL('../src/memory/pipeline/semantic/README.md', import.meta.url), read, {
  title: 'Read and select semantic memory',
  script: 'docs:semantic-memory-read-readme',
  introduction: [
    'LoadRelevant searches a vector or server-text store for the current query.',
    'The budget decision selects what fits, and Format writes the recall message.',
  ].join(' '),
});
