import { Agent, defineTool, isPaused, pauseHere, resumeToolResult } from '../../src/index.js';
import { mock } from '../../src/doors/providers.js';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'features/page-tool-result',
  title: 'Resume a page tool with a declared result',
  group: 'features',
  description: 'Check the current view before reporting a result for a paused read.',
  defaultInput: null,
  providerSlots: [],
  tags: ['feature', 'pause', 'resume', 'tools'],
};

// The host owns the viewer and view associated with this checkpoint.
// The fixture changes the visible revision while the read is pending.
const pending = { viewer: 'reader', view: 'orders', revision: 5 };
function readCurrentView() {
  return { viewer: 'reader', canRead: true, view: 'orders', revision: 6, count: 12 };
}

export async function run(): Promise<unknown> {
  const provider = mock({
    replies: [
      { toolCalls: [{ id: 'read-1', name: 'read_view', args: {} }] },
      { content: 'The view changed. The original count is unavailable.' },
    ],
  });
  // #region page-result
  const agent = Agent.create({ provider, model: 'mock' })
    .configure(() => ({ appendedInstructions: 'Report counts for the requested revision only.' }))
    .tool(
      defineTool({
        name: 'read_view',
        description: 'Read the visible count for the requested revision.',
        inputSchema: { type: 'object', properties: {} },
        execute: () => pauseHere({ view: pending.view, revision: pending.revision }),
      }),
    )
    .build();
  const paused = await agent.run({ message: 'How many orders were visible?' });
  if (!isPaused(paused)) throw new Error('Expected the page read to pause.');

  const current = readCurrentView();
  if (current.viewer !== pending.viewer || current.view !== pending.view) {
    // Leave this checkpoint untouched for the matching viewer and view.
    throw new Error('This page does not own the pending read.');
  }
  if (!current.canRead) {
    return agent.resume(
      paused.checkpoint,
      resumeToolResult({ status: 'denied', content: 'Read denied.' }),
    );
  }
  if (current.revision !== pending.revision) {
    return agent.resume(
      paused.checkpoint,
      resumeToolResult({ status: 'failure', content: 'View changed.' }),
      { appendedInstructions: 'Ask before reading another revision.' },
    );
  }
  return agent.resume(
    paused.checkpoint,
    resumeToolResult({
      status: 'success',
      content: { revision: current.revision, count: current.count },
    }),
  );
  // #endregion page-result
}

if (isCliEntry(import.meta.url)) {
  run()
    .then(printResult)
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
