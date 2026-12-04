import { Agent, type LLMProvider } from '../../src/index.js';
import { defineMemory, InMemoryStore, readEpisodicTurnFacts } from '../../src/doors/memory.js';
import { mock } from '../../src/doors/providers.js';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'memory/15-episodic-turn-facts',
  title: 'Episodic memory with host facts',
  group: 'memory',
  description: 'Record the host selection and its observation time alongside an assistant turn.',
  defaultInput: 'What is the current selection?',
  providerSlots: ['default'],
  tags: ['memory', 'episodic', 'facts', 'redaction'],
};

export async function run(input: string, provider?: LLMProvider): Promise<string> {
  // #region facts
  const store = new InMemoryStore();
  const identity = { conversationId: 'example' };
  const selection = { id: 'queue-7', observedAt: '2026-12-03T07:19:58Z' };
  const memory = defineMemory({
    id: 'chat',
    type: 'episodic',
    strategy: { kind: 'window', size: 10 },
    store,
    turnFacts: ({ identity: turnIdentity }) =>
      turnIdentity.conversationId === identity.conversationId
        ? { selection: selection.id, observedAt: selection.observedAt, internalLabel: 'private' }
        : undefined,
  });
  const agent = Agent.create({
    provider: provider ?? mock({ reply: 'Selection recorded.' }),
    model: 'mock',
    redact: { fields: { turnFacts: ['internalLabel'] } },
  })
    .memory(memory)
    .build();
  await agent.run({ message: input, identity });

  const saved = await store.list(identity);
  const observations = saved.entries.map(readEpisodicTurnFacts);
  const available = observations.find((observation) => observation.status === 'available');
  // #endregion facts
  return JSON.stringify(available);
}

if (isCliEntry(import.meta.url)) {
  run(meta.defaultInput ?? '')
    .then(printResult)
    .catch(console.error);
}
