import { mockEmbedder } from '../dist/esm/memory/embedding/mockEmbedder.js';
import { InMemoryStore } from '../dist/esm/memory/store/InMemoryStore.js';
import { buildIndexChart } from '../dist/esm/rag/indexCorpus.js';
import { writeWalkerGuide } from './lib/write-walker-guide.mjs';

const chart = buildIndexChart({
  source: { text: 'Example document', uri: 'example.txt' },
  store: new InMemoryStore(),
  embedder: mockEmbedder(),
});

writeWalkerGuide(new URL('../src/rag/indexCorpus/README.md', import.meta.url), chart, {
  title: 'Index a document corpus',
  script: 'docs:corpus-index-readme',
  introduction: [
    'Plan identifies which chunks to embed, skip or remove.',
    'The embedding loop processes bounded windows, then the report records what was written.',
  ].join(' '),
});
