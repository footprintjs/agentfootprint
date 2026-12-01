import { buildCacheSubflow } from '../dist/esm/core/agent/buildCacheSubflow.js';
import { writeWalkerGuide } from './lib/write-walker-guide.mjs';

writeWalkerGuide(
  new URL('../src/core/agent/buildCacheSubflow/README.md', import.meta.url),
  buildCacheSubflow(),
  {
    title: 'Decide which prompt-cache markers to offer',
    script: 'docs:cache-readme',
    introduction: [
      'Flat and grouped Agent mount `sf-cache` before CallLLM.',
      'The input mapper records positions in the post-window conversation and the gate inputs.',
      'The native gate clears the markers when caching is disabled, the hit rate is low or skill churn is high.',
      'The parent keeps the rolling skill history and replaces the prior iteration’s markers with this result.',
      'CallLLM gives the surviving markers to the provider strategy and records the markers that strategy actually applied.',
    ].join(' '),
  },
);
