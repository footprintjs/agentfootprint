import { buildInjectionEngineSubflow } from '../dist/esm/injection-engine/buildInjectionEngineSubflow.js';
import { writeWalkerGuide } from './lib/write-walker-guide.mjs';

writeWalkerGuide(
  new URL('../src/injection-engine/buildInjectionEngineSubflow/README.md', import.meta.url),
  buildInjectionEngineSubflow({ injections: [] }),
  {
    title: 'Evaluate and route injections',
    script: 'docs:injection-engine-readme',
    introduction: [
      'Gather records the turn inputs and resolves configured role visibility.',
      'Evaluate applies the existing triggers and publishes active injections.',
      'Route and Delta record the slot buckets and their changes for readers.',
    ].join(' '),
  },
);
