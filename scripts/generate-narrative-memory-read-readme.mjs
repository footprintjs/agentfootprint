import { narrativePipeline } from '../dist/esm/memory/pipeline/narrative.js';
import { InMemoryStore } from '../dist/esm/memory/store/InMemoryStore.js';
import { writeWalkerGuide } from './lib/write-walker-guide.mjs';

const { read } = narrativePipeline({ store: new InMemoryStore() });

writeWalkerGuide(new URL('../src/memory/pipeline/narrative/README.md', import.meta.url), read, {
  title: 'Read and select narrative memory',
  script: 'docs:narrative-memory-read-readme',
  introduction: [
    'LoadRecent reads recent beats for the current identity.',
    'The budget decision selects what fits, and Format joins the selected beats in order.',
  ].join(' '),
});
