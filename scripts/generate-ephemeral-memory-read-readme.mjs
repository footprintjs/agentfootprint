import { ephemeralPipeline } from '../dist/esm/memory/pipeline/ephemeral.js';
import { InMemoryStore } from '../dist/esm/memory/store/InMemoryStore.js';
import { writeWalkerGuide } from './lib/write-walker-guide.mjs';

const { read } = ephemeralPipeline({ store: new InMemoryStore() });

writeWalkerGuide(new URL('../src/memory/pipeline/ephemeral/README.md', import.meta.url), read, {
  title: 'Read ephemeral memory',
  script: 'docs:ephemeral-memory-read-readme',
  introduction: [
    'LoadRecent reads pre-seeded entries from storage.',
    'The budget decision selects entries for the formatter. This preset mounts only a reader.',
  ].join(' '),
});
