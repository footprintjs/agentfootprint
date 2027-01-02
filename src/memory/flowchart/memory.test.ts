import { flowChart, type TypedScope } from 'footprintjs';
import { expect, it } from 'vitest';
import { Agent } from '../../core/Agent.js';
import { mock } from '../../llm-providers.js';
import { compareStrategyArms, manifestFromEvents } from '../../context-bisect/index.js';
import type { AgentfootprintEvent } from '../../events/registry.js';
import {
  flowchartAsMemory,
  InMemoryStore,
  mockEmbedder,
  type MemoryState,
} from '../../doors/memory.js';

const quiet = { thinkingMs: 0, chunkDelayMs: 0 };
const id = 'notes';
const name = 'same-words';

interface Choice extends MemoryState {
  scores: { text: string; score: number }[];
  chosen: string;
}

const score = (scope: TypedScope<Choice>) => {
  const question = scope.messages.at(-1)!.content;
  scope.scores = ['parking', 'refund'].map((text) => ({
    text,
    score: Number(question.includes(text)),
  }));
};
const choose = (scope: TypedScope<Choice>) => {
  scope.chosen = scope.scores.reduce((a, b) => (b.score > a.score ? b : a)).text;
};
const handOver = (scope: TypedScope<Choice>) => {
  scope.formatted = [{ role: 'system', content: `NOTE: ${scope.chosen}` }];
};
const read = flowChart<Choice>('Score every note', score, 'score')
  .addFunction('Choose one', choose, 'choose')
  .addFunction('Hand it over', handOver, 'hand-over')
  .build();

it('keeps native memory steps and passes the selected note to the provider', async () => {
  const requests: string[] = [];
  const steps: string[] = [];
  const provider = mock({
    ...quiet,
    respond(request) {
      requests.push(JSON.stringify(request));
      return 'ok';
    },
  });
  const agent = Agent.create({ provider, model: 'offline' })
    .system('You answer for the shop.')
    .memory(flowchartAsMemory({ id, name, read }))
    .build();
  try {
    agent.attach({
      id: 'check-addresses',
      onStageExecuted(event) {
        const at = event.traversalContext?.runtimeStageId;
        if (at?.startsWith('sf-memory-read-notes/')) steps.push(at);
      },
    });
    expect(await agent.run({ message: 'What happened to the refund?' })).toBe('ok');
    expect(requests[0]).toContain('NOTE: refund');
    expect(requests[0]).not.toContain('NOTE: parking');
    expect(steps).toEqual([
      expect.stringMatching(/^sf-memory-read-notes\/score#\d+$/),
      expect.stringMatching(/^sf-memory-read-notes\/choose#\d+$/),
      expect.stringMatching(/^sf-memory-read-notes\/hand-over#\d+$/),
    ]);
    expect(agent.getSnapshot()?.sharedState).toMatchObject({ memoryHandoverCount_notes: 1 });
  } finally {
    await agent.shutdown();
  }
});

it('labels stateless lookups as sources unless the caller chooses otherwise', () => {
  const lookup = { id, name, read };
  const store = new InMemoryStore();
  expect(flowchartAsMemory(lookup).flavor).toBe('rag');
  expect(flowchartAsMemory({ ...lookup, store }).flavor).toBe('memory');
  expect(flowchartAsMemory({ ...lookup, write: read }).flavor).toBe('memory');
  expect(flowchartAsMemory({ ...lookup, flavor: 'memory' }).flavor).toBe('memory');
  expect(flowchartAsMemory({ ...lookup, store, flavor: 'rag' }).flavor).toBe('rag');
});

it('refuses invalid definitions at registration', () => {
  for (const [field, value] of [
    ['id', ' '],
    ['name', ''],
    ['read', undefined],
    ['write', {}],
    ['timing', 'later'],
    ['flavor', 'unknown'],
  ] as const) {
    expect(() => flowchartAsMemory({ id, name, read, [field]: value })).toThrow(field);
  }
});

const bad = [
  { test: 'never set', field: 'missing', kind: 'missing' },
  { test: 'misspelled', field: 'formated', value: [], kind: 'missing' },
  { test: 'text', value: 'private note', kind: 'string' },
  { test: 'text list', value: ['private note'], kind: 'string', path: '[0]' },
  {
    test: 'bad role',
    value: [{ role: 'private note', content: 'x' }],
    kind: 'string',
    path: '[0].role',
  },
  { test: 'no role', value: [{ content: 'private note' }], kind: 'missing', path: '[0].role' },
  { test: 'no content', value: [{ role: 'system' }], kind: 'missing', path: '[0].content' },
  { test: 'blank', value: [{ role: 'system', content: '  ' }], kind: 'blank', path: '[0].content' },
  { test: 'bad item', value: [{ role: 'system', content: 'ok' }, null], kind: 'null', path: '[1]' },
];

it.each(bad)(
  'rejects $test before the model sees the question',
  async ({ field, value, kind, path }) => {
    const broken = flowChart<MemoryState>(
      'Hand it over',
      (scope) => {
        if (field !== 'missing') scope.$setValue(field ?? 'formatted', value);
      },
      'handover',
    ).build();
    let calls = 0;
    const provider = mock({
      ...quiet,
      respond: () => {
        calls++;
        return 'wrong';
      },
    });
    const agent = Agent.create({ provider, model: 'offline' })
      .memory(flowchartAsMemory({ id, name, read: broken }))
      .build();
    try {
      const failure = await agent.run({ message: 'refund?' }).then(
        () => 'unexpected success',
        (error: Error) => error.message,
      );
      expect(failure).toContain('notes');
      expect(failure).toContain('formatted' + (path ?? ''));
      expect(failure).toContain(kind);
      expect(failure).not.toContain('private note');
      expect(calls).toBe(0);
    } finally {
      await agent.shutdown();
    }
  },
);

it('accepts an explicit empty result and records zero in the parent snapshot', async () => {
  const empty = flowChart<MemoryState>(
    'Nothing fits',
    (scope) => {
      scope.formatted = [];
    },
    'empty',
  ).build();
  const agent = Agent.create({ provider: mock({ ...quiet, reply: 'ok' }), model: 'offline' })
    .memory(flowchartAsMemory({ id, name, read: empty }))
    .build();
  try {
    expect(await agent.run({ message: 'refund?' })).toBe('ok');
    expect(agent.getSnapshot()?.sharedState).toMatchObject({ memoryHandoverCount_notes: 0 });
  } finally {
    await agent.shutdown();
  }
});

it('catches the old memory in a run labelled with the new arm', async () => {
  const newest = flowChart<MemoryState>(
    'Newest',
    (scope) => {
      scope.formatted = [{ role: 'system', content: 'parking' }];
    },
    'newest',
  ).build();
  const result = await compareStrategyArms({
    arms: ['newest', name].map((retrieval) => ({
      id: retrieval,
      facets: { memory: { id, retrieval } },
    })),
    samples: 2,
    embedder: mockEmbedder(),
    runner: async (arm) => {
      const provider = mock({ ...quiet, reply: arm.id });
      const agent = Agent.create({ provider, model: 'offline' })
        .memory(flowchartAsMemory({ id, name: 'newest', read: newest }))
        .build();
      try {
        const events: AgentfootprintEvent[] = [];
        agent.on('*', (event) => events.push(event));
        const output = await agent.run({ message: 'refund?' });
        if (typeof output !== 'string') throw new Error('Expected an answer');
        return { output, manifest: manifestFromEvents(events) };
      } finally {
        await agent.shutdown();
      }
    },
  });
  expect(result.arms[0].application.applied).toBe(true);
  expect(result.arms[1].application.mismatches).toEqual([
    { facet: 'memory.retrieval', declared: name, observed: 'newest' },
  ]);
  expect(result.arms[1].verdict?.verdict).toBe('inconclusive');
});
