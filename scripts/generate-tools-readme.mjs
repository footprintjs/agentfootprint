import { buildToolsSlot } from '../dist/esm/core/slots/buildToolsSlot.js';
import { writeWalkerGuide } from './lib/write-walker-guide.mjs';

writeWalkerGuide(
  new URL('../src/core/slots/buildToolsSlot/README.md', import.meta.url),
  buildToolsSlot({ tools: [] }),
  {
    title: 'Discover and compose the tools slot',
    script: 'docs:tools-readme',
    introduction: [
      'Discover refreshes the tool provider catalog for the current component and iteration.',
      'Compose resolves the ordered tool offer from the registry, provider and active skills.',
      'It records the tools actually served and reports overflow without truncating their schemas.',
    ].join(' '),
  },
);
