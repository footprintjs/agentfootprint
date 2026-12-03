import { buildInvocationChart } from '../dist/esm/core/LLMCall/invocation/chart.js';
import { writeWalkerGuide } from './lib/write-walker-guide.mjs';

const chart = buildInvocationChart({
  provider: {
    name: 'guide',
    async complete() {
      throw new Error('The invocation guide must not run the provider.');
    },
  },
  model: 'guide',
  systemPromptValue: 'Read the invoice.',
  recordReceiptValue: true,
  recordSystemPromptValue: false,
  runIdOf: () => 'guide',
  thinkingHandler: { id: 'guide', normalize: () => [] },
});

writeWalkerGuide(new URL('../src/core/LLMCall/invocation/README.md', import.meta.url), chart, {
  title: 'Invoke a standalone LLMCall',
  script: 'docs:llmcall-invocation-readme',
  introduction: [
    'Initialize prepares the invocation’s context and cost counters.',
    'CallLLM assembles the provider request, records its receipt when enabled, and handles the response.',
    'NormalizeThinking runs only when a handler is configured. ExtractFinal marks the final answer.',
  ].join(' '),
});
