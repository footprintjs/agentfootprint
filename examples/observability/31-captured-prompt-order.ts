/**
 * Replay one captured request with two system-prompt orders using a local mock.
 * No tools run and no network traffic is generated.
 */
import { compareStrategyArms, createCapturedRequestReplay } from '../../src/observe.js';
import { mockEmbedder } from '../../src/memory/index.js';
import { mock } from '../../src/doors/providers.js';
import { isCliEntry, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'observability/31-captured-prompt-order',
  title: 'Compare two orders of a captured prompt',
  group: 'observability',
  description: 'Replay an unchanged request and a proposed reorder with a local adapter.',
  defaultInput: null,
  providerSlots: [],
  tags: ['observability', 'ablation', 'context'],
};

// #region study
export async function run() {
  const pieces = [
    { id: 'base', text: 'Answer concisely.' },
    { id: 'run-append', text: 'Use the selected record.', removable: true },
  ];
  const separator = '\n\n';
  // Capture these JSON bytes at your adapter's request input in a real study.
  const requestJson = JSON.stringify({
    model: 'offline',
    systemPrompt: pieces.map((piece) => piece.text).join(separator),
    messages: [{ role: 'user', content: 'Which record?' }],
  });
  const adapter = mock({
    respond: (request) => (request.systemPrompt?.startsWith('Use') ? 'pointed' : 'asked'),
  });
  const { armRunner } = createCapturedRequestReplay({
    requestJson,
    adapter,
    method: 'complete',
    separator,
    systemPieces: pieces,
  });
  const result = await compareStrategyArms({
    arms: [
      { id: 'rules-last', systemOrder: ['base', 'run-append'] },
      { id: 'rules-first', systemOrder: ['run-append', 'base'] },
    ],
    runner: armRunner,
    embedder: mockEmbedder(),
    answerChanged: (before, after) => before !== after,
    samples: 3,
  });
  console.log(result.arms[1]?.verdict?.verdict);
}
// #endregion study

if (isCliEntry(import.meta.url))
  run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
