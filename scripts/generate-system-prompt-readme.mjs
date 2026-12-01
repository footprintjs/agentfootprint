import { buildSystemPromptSlot } from '../dist/esm/core/slots/buildSystemPromptSlot.js';
import { writeWalkerGuide } from './lib/write-walker-guide.mjs';

writeWalkerGuide(
  new URL('../src/core/slots/buildSystemPromptSlot/README.md', import.meta.url),
  buildSystemPromptSlot({ prompt: '' }),
  {
    title: 'Compose the system prompt',
    script: 'docs:system-prompt-readme',
    introduction: [
      'The System Prompt slot resolves the base prompt and adds active system-prompt injections in order.',
      'It records the fragments and composition through the existing context keys.',
      'Overflow is recorded and warned once per chart without truncating the prompt.',
    ].join(' '),
  },
);
