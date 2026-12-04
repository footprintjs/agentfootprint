/** A scoped directory in a Bedrock SDK command, using a local client. */
import {
  Agent,
  readTurnResourceCatalog,
  type TurnCatalogSnapshot,
  type TurnCatalogAddress,
  type TurnCatalogContext,
  type TurnResourceCatalog,
} from 'agentfootprint';
import { bedrock } from 'agentfootprint/providers';

const model = 'anthropic.claude-sonnet-4-5-20250929-v1:0';
const identity = { conversationId: 'dashboard', principal: 'reader' };
const held = new Map<
  string,
  { snapshot: TurnCatalogSnapshot & { origin: TurnCatalogContext }; retained: boolean }
>();

// Host-owned associations survive a fresh Agent. A durable host persists these with its snapshots.
const legs = new Map<string, string>();
const owns = (key: TurnCatalogAddress, runId: string) => legs.get(runId) === JSON.stringify(key);

// #region catalog
const directory: TurnResourceCatalog = {
  async capture(turn, limits) {
    if (turn.identity.principal !== 'reader') return { status: 'withheld' };
    const snapshot: TurnCatalogSnapshot = {
      ref: turn.runId,
      generation: '1',
      asOf: turn.startedAt,
      status: 'complete',
      rows: [{ kind: 'dashboard', ref: 'capacity-east', label: 'East capacity' }],
    };
    held.set(turn.runId, {
      snapshot: { ...snapshot, origin: turn },
      retained: limits.retainForRecording,
    });
    return snapshot;
  },
  async reopen(key) {
    return held.get(key.ref)?.snapshot;
  },
  continuations: {
    owns,
    bind(key, previous, next) {
      const original = held.get(key.ref)?.snapshot;
      if (
        !original ||
        original.origin.runId !== key.runId ||
        original.generation !== key.generation ||
        original.asOf !== key.startedAt ||
        original.origin.turn !== key.turn ||
        original.origin.identity.conversationId !== key.identity.conversationId ||
        original.origin.identity.principal !== key.identity.principal ||
        original.origin.identity.tenant !== key.identity.tenant ||
        (previous !== key.runId && !owns(key, previous)) ||
        (legs.has(next) && !owns(key, next))
      )
        return false;
      legs.set(next, JSON.stringify(key));
      return true;
    },
  },
  canRecover(key, user) {
    return user.principal === 'reader' && held.has(key.runId);
  },
  canServe(key, recipient) {
    return recipient.model === model && held.has(key.runId);
  },
  canRead(key, user) {
    return user.principal === 'reader' && held.get(key.runId)?.retained === true;
  },
};
// #endregion catalog

class Command {
  constructor(readonly input: unknown) {}
}
const provider = bedrock({
  _commands: { Converse: Command, ConverseStream: Command },
  _client: {
    async send() {
      return {
        output: { message: { content: [{ text: 'Directory received.' }] } },
        stopReason: 'end_turn',
      };
    },
  },
});
async function main() {
  const agent = Agent.create({ provider, model, turnResourceCatalog: directory }).build();
  try {
    await agent.run({ message: 'What can I inspect?', identity });
    const capture = agent.checkpoint()?.turnCatalogCapture;
    if (!capture) throw new Error('Missing catalog capture');
    console.log(await readTurnResourceCatalog(capture, directory, identity));
  } finally {
    await agent.shutdown();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
