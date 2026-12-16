/** Record direct native passes and reopen an exact child without reading the root. */
import {
  Agent,
  bindArtifacts,
  defineTool,
  inMemoryArtifacts,
  RECORDING_INDEX_ARTIFACT_KIND,
} from '../../src/index.js';
import { mock } from '../../src/doors/providers.js';
import { openSavedPassIndex } from '../../src/doors/observe.js';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta = {
  id: 'features/151-pass-index',
  title: 'Read a saved ReAct pass',
  group: 'features',
  description: 'Inspect one model call from a partial pass index and withdraw permission.',
  defaultInput: 'Check the stock level.',
  providerSlots: [],
  tags: ['features', 'observability'],
} satisfies ExampleMeta;

export async function run(message: string): Promise<unknown> {
  const store = inMemoryArtifacts();
  const identity = { conversationId: 'inventory' };
  const provider = mock({
    replies: [{ toolCalls: [{ id: 'one', name: 'stock', args: {} }] }, 'Three remaining.'],
  });
  const stock = defineTool({
    name: 'stock',
    description: 'Check availability',
    inputSchema: { type: 'object' },
    execute: () => 'Three remaining.',
  });
  // #region pass
  const agent = Agent.create({
    provider,
    model: 'mock',
    reactMode: 'dynamic-whole-pass',
    artifacts: { store, recordings: { layout: 'parts' } },
  })
    .tool(stock)
    .build();
  try {
    await agent.run({ message, identity });
    const files = await store.list(identity);
    const ticket = files.artifacts.find((row) => row.kind === RECORDING_INDEX_ARTIFACT_KIND);
    if (!ticket) throw new Error('Missing recording index');
    // An application checks the viewer's current grant for this recording here.
    let allowed = true;
    const index = await openSavedPassIndex(bindArtifacts(store, identity), ticket.ref, {
      authorized: () => allowed,
    });
    if (index.status !== 'ready') return index;
    const selected = index.passes[1];
    if (!selected) throw new Error('Expected a second visit');
    const call = await index.readPass(selected);
    if (call.status !== 'ready') return call;
    allowed = false;
    const revoked = await index.readPass(selected);
    return {
      scope: index.scope,
      visits: index.passes.length,
      epoch: call.view.epoch,
      revoked: revoked.status,
    };
  } finally {
    await agent.shutdown();
  }
  // #endregion pass
}

if (isCliEntry(import.meta.url)) {
  run(meta.defaultInput)
    .then(printResult)
    .catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    });
}
