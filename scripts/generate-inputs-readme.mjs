import { buildInputsSubflow } from '../dist/esm/core/agent/honesty/inputs/chart.js';
import { writeWalkerGuide } from './lib/write-walker-guide.mjs';

writeWalkerGuide(
  new URL('../src/core/agent/honesty/inputs/README.md', import.meta.url),
  buildInputsSubflow({ toolOfFor: () => () => undefined, sources: {} }),
  {
    title: 'Input argument resolution',
    script: 'docs:inputs-readme',
    introduction:
      'The `sf-inputs` subflow runs after the model call and before Route when the inputs layer is armed. This chart shows the declared-source variant. Without declared sources, verification reads the declared default or the value proposed by the model.',
  },
);
