import { llmRouter } from '../dist/esm/patterns/LlmRouter.js';
import { writeWalkerGuide } from './lib/write-walker-guide.mjs';

const { step } = llmRouter({
  provider: {
    name: 'guide',
    async complete() {
      throw new Error('The routing guide must not run the provider.');
    },
  },
  model: 'guide',
  agents: [
    { id: 'billing', description: 'Invoices and refunds.' },
    { id: 'tech', description: 'Login and outages.' },
  ],
});

writeWalkerGuide(new URL('../src/patterns/LlmRouter/README.md', import.meta.url), step.getSpec(), {
  title: 'Read and record a routing decision',
  script: 'docs:router-step-readme',
  introduction: [
    'Seed records the input for the router’s LLM call.',
    'Decide parses the response, records the selected ID and returns the handoff.',
    'Swarm owns dispatch to the selected member.',
  ].join(' '),
});
