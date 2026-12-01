import { buildThinkingSubflow } from '../dist/esm/core/slots/buildThinkingSubflow.js';
import { writeWalkerGuide } from './lib/write-walker-guide.mjs';

writeWalkerGuide(
  new URL('../src/core/slots/buildThinkingSubflow/README.md', import.meta.url),
  buildThinkingSubflow({ id: 'example', normalize: () => [] }, 'example'),
  {
    title: 'Normalize provider thinking',
    script: 'docs:thinking-readme',
    introduction: [
      'Flat Agent, grouped Agent and standalone LLMCall mount `sf-thinking` after CallLLM when a handler is configured.',
      'Its single stage uses the handler ID in the stage address. Missing input writes an empty block list.',
      'A handler error also writes an empty list and emits the existing parse-failure event within the chart.',
      'On success the stage strips `providerMeta` from the recorded blocks and preserves signatures and order.',
      'The summary event includes recorded blocks when the list is nonempty.',
    ].join(' '),
  },
);
