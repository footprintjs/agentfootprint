import { defaultPipeline } from '../dist/esm/memory/pipeline/default.js';
import { InMemoryStore } from '../dist/esm/memory/store/InMemoryStore.js';
import { writeWalkerGuide } from './lib/write-walker-guide.mjs';

const { read } = defaultPipeline({
  store: new InMemoryStore(),
  summarize: {
    recent: 2,
    async llm() {
      throw new Error('The read guide must not run the summarizer.');
    },
  },
  decay: { halfLifeMs: 60_000 },
});

writeWalkerGuide(new URL('../src/memory/pipeline/default/README.md', import.meta.url), read, {
  title: 'Read and select episodic memory',
  script: 'docs:default-memory-read-readme',
  introduction: [
    'LoadRecent reads memory for the current identity.',
    'The diagram includes the optional Summarize and FilterByDecay stages in their execution order.',
    'The budget decision picks entries or skips recall, and Format writes the memory message.',
  ].join(' '),
});
