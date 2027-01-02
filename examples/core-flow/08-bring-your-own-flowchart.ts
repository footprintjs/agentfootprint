/** Run offline with npx tsx examples/core-flow/08-bring-your-own-flowchart.ts */
import assert from 'node:assert/strict';
import { flowChart } from 'footprintjs';
import {
  Agent,
  flowchartAsRunner,
  flowchartAsTool,
  unconfiguredArtifacts,
} from '../../src/index.js';
import { flowchartAsMemory, type MemoryState } from '../../src/doors/memory.js';
import { unconfiguredCredentialProvider } from '../../src/identity.js';
import { mock } from '../../src/doors/providers.js';
import { readOuterRun, recordRun } from '../../src/observe.js';
import { isCliEntry, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'core-flow/08-bring-your-own-flowchart',
  title: 'Bring your own flowchart',
  group: 'core-flow',
  defaultInput: null,
  description:
    'Ask the same three questions with two memory rules and check which rule supplied each answer.',
  tags: ['memory', 'flowchart', 'recording'],
  providerSlots: [],
};

const notes = ['Refund sent Friday.', 'Bank closed Monday.', 'Parking opens at eight.'];
const questions = [
  'When was my refund sent?',
  'When is the bank closed?',
  'When does parking open?',
];

// #region lookup
function lookup(message: string) {
  const words = message.toLowerCase().split(/\W+/);
  return notes.find((note) => words.includes(note.split(' ')[0]!.toLowerCase()));
}
// #endregion lookup

// #region tool
const findNote = flowChart<{ answer: string }>(
  'Find a shop note',
  (scope) => {
    const { message } = scope.$getArgs<{ message: string }>();
    scope.answer = lookup(message) ?? 'No matching note.';
  },
  'find',
).build();

export const tool = flowchartAsTool({
  name: 'shop_notes',
  description: 'Find a note about refunds, the bank or parking.',
  inputSchema: {
    type: 'object',
    properties: { message: { type: 'string' } },
    required: ['message'],
  },
  flowchart: findNote,
  resultMapper: (snapshot) => String(snapshot.values.answer),
});
// #endregion tool

// #region memory
function memory(name: 'newest' | 'same-words') {
  const read = flowChart<MemoryState>(
    'Pick a note',
    (scope) => {
      const question = scope.messages.at(-1)!.content;
      const note = name === 'newest' ? notes.at(-1) : lookup(question);
      scope.formatted = note ? [{ role: 'system', content: note }] : [];
    },
    'pick',
  ).build();
  return flowchartAsMemory({ id: 'notes', name, read });
}
// #endregion memory

// #region runner
const flowchart = flowChart<{ message: string; answer: string }>(
  'Answer directly',
  (scope) => {
    scope.answer = lookup(scope.message) ?? 'No matching note.';
  },
  'answer',
).build();

const mine = flowchartAsRunner({
  id: 'shop',
  name: 'Shop lookup',
  version: '1.0.0',
  flowchart,
  answer: (state) => state.answer,
});
// #endregion runner

// A stand-in for the model. It can repeat only a note it actually received.
const provider = mock({
  thinkingMs: 0,
  chunkDelayMs: 0,
  respond(request) {
    return notes.find((note) => JSON.stringify(request).includes(note)) ?? 'No matching note.';
  },
});

export async function run() {
  const result = await tool.execute(
    { message: questions[0] },
    {
      toolCallId: 'lookup',
      iteration: 1,
      credentials: unconfiguredCredentialProvider(),
      hasCredentials: false,
      artifacts: unconfiguredArtifacts(),
      hasArtifacts: false,
      progress: () => undefined,
    },
  );
  assert.equal(result, 'Refund sent Friday.');
  const rows = [];
  for (const message of questions) {
    for (const name of ['newest', 'same-words'] as const) {
      // #region agent
      const agent = Agent.create({ provider, model: 'offline' })
        .system('You answer for the shop.')
        .memory(memory(name))
        .build();
      // #endregion agent
      const recorder = recordRun(agent);
      try {
        const answer = await agent.run({ message });
        const saved = recorder.toRecording();
        const configured = saved.events.find(
          (e) => e.type === 'agentfootprint.agent.run_configured',
        );
        assert(configured?.type === 'agentfootprint.agent.run_configured');
        const row = configured.payload.memories.find((entry) => entry.id === 'notes');
        assert.equal(row?.flavor, 'rag');
        const rule = row?.retrieval;
        assert.equal(rule, name);
        const result = await readOuterRun(saved);
        assert.equal(result?.question, message);
        assert.equal(result?.answer, answer);
        assert.equal(answer, name === 'newest' ? notes.at(-1) : lookup(message));
        rows.push({ message, rule, answer });
      } finally {
        recorder.stop();
        await agent.shutdown();
      }
    }
  }
  console.table(rows);
  // #region record
  const recorder = recordRun(mine);
  try {
    await mine.run({ message: 'When was my refund sent?' });
    const result = await readOuterRun(recorder.toRecording());
    console.log(result);
    assert.equal(result?.answer, 'Refund sent Friday.');
    assert(result?.chart.digest);
  } finally {
    recorder.stop();
    await mine.shutdown();
  }
  // #endregion record
  return rows;
}

if (isCliEntry(import.meta.url)) {
  run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
