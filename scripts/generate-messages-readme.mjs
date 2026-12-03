import { buildMessagesSlot } from '../dist/esm/core/slots/buildMessagesSlot.js';
import { writeWalkerGuide } from './lib/write-walker-guide.mjs';

writeWalkerGuide(
  new URL('../src/core/slots/buildMessagesSlot/README.md', import.meta.url),
  buildMessagesSlot(),
  {
    title: 'Compose conversation message records',
    script: 'docs:messages-readme',
    introduction: [
      'Compose projects the ordered conversation history into observation records with attribution, recency and budget pressure.',
      'Provider request assembly reads the original history independently.',
    ].join(' '),
  },
);
