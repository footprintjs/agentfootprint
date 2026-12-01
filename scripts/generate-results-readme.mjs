import { buildResultsSubflow } from '../dist/esm/core/agent/honesty/results/chart.js';
import { writeWalkerGuide } from './lib/write-walker-guide.mjs';

writeWalkerGuide(
  new URL('../src/core/agent/honesty/results/README.md', import.meta.url),
  buildResultsSubflow({ toolOfFor: () => () => undefined }),
  {
    title: 'Result period evidence',
    script: 'docs:results-readme',
    introduction:
      'The `sf-results` subflow runs at the loop head before compaction when the results layer is armed. It checks the batch that just ran and files period evidence for its calls.',
  },
);
