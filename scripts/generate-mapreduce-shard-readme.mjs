import { LLMCall } from '../dist/esm/core/LLMCall.js';
import { buildShardChart } from '../dist/esm/patterns/MapReduce/chart.js';
import { writeWalkerGuide } from './lib/write-walker-guide.mjs';

const inner = LLMCall.create({
  provider: {
    name: 'guide',
    async complete() {
      throw new Error('The shard guide must not run the provider.');
    },
  },
  model: 'guide',
}).build();
const chart = buildShardChart(0, inner, () => {});

writeWalkerGuide(new URL('../src/patterns/MapReduce/README.md', import.meta.url), chart, {
  title: 'Run a MapReduce shard',
  script: 'docs:mapreduce-shard-readme',
  introduction: [
    'Unpack selects one positional shard and records the run it serves.',
    'InnerCall mounts the existing LLMCall and receives that shard as its message.',
    'Return forwards the shard result to the existing Parallel reducer.',
  ].join(' '),
});
