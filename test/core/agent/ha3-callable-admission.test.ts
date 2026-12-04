import { expect, it } from 'vitest';
import { Agent, defineTool, inMemoryArtifacts, PRESENT_TOOL_NAME } from '../../../src/index.js';
import { enrollInnerArtifactStore } from '../../../src/doors/hosting.js';
import { withInitialArgumentConstraint } from '../../../src/doors/security.js';
import { mock } from '../../../src/llm-providers.js';
import { callThen, checkerOf, rows } from './fixtures/innerCalls.js';

it('looks up an ordinary tool named present only at its invocation', async () => {
  const timeline: string[] = [];
  const definition = defineTool({
    name: PRESENT_TOOL_NAME,
    description: 'A local application tool.',
    execute: () => {
      timeline.push('body');
      return 'application result';
    },
  });
  const child = {
    ...definition,
    get execute() {
      timeline.push('lookup');
      return definition.execute;
    },
  };
  const parent = defineTool({
    name: 'compose',
    description: 'Call the application tool.',
    execute: (_args, context) => context.tools!.call(PRESENT_TOOL_NAME, {}),
  });
  const agent = Agent.create({ model: 'mock', provider: mock({ replies: callThen() }) })
    .tools([parent, child])
    .build();
  try {
    timeline.length = 0;
    expect(await agent.run({ message: 'Run the application fixture.' })).toBe('done');
    expect(timeline).toEqual(['lookup', 'body']);
    expect(rows(agent)).toMatchObject([{ toolName: PRESENT_TOOL_NAME, entered: true }]);
  } finally {
    await agent.shutdown();
  }
});

it.each([
  ['stable', 1, 1, 0],
  ['read admission', 0, 0, 1],
  ['body entry', 1, 0, 1],
] as const)(
  'validates authority after callable lookup at %s',
  async (edge, reads, entries, retired) => {
    const identity = { conversationId: 'ha3-callable-fixture' };
    const store = inMemoryArtifacts();
    const { meta } = await store.put(identity, {
      kind: 'fixture/data',
      mediaType: 'text/plain',
      data: 'sample',
    });
    let generation: object | undefined = {};
    let retirementCount = 0;
    let inStoreAdmission = false;
    let afterFinalPermission = 0;
    let toolChecks = 0;
    let preparedReads = 0;
    let issuedReads = 0;
    let bodyEntries = 0;

    const definition = defineTool({
      name: 'read_fixture',
      description: 'Read one scoped fixture value.',
      inputSchema: {
        type: 'object',
        properties: { item: { type: 'string' } },
        required: ['item'],
      },
      wants: { item: 'fixture/data' },
      execute: ({ item }) => {
        bodyEntries++;
        return item;
      },
    });
    const child = {
      ...definition,
      get execute() {
        if (edge === 'read admission' && inStoreAdmission) retire();
        if (afterFinalPermission > 0 && --afterFinalPermission === 0) retire();
        return definition.execute;
      },
    };
    function retire() {
      generation = undefined;
      retirementCount++;
    }
    const parent = defineTool({
      name: 'compose',
      description: 'Call the scoped reader.',
      async execute(_args, context) {
        try {
          return await context.tools!.call(
            'read_fixture',
            { item: meta.ref },
            { resolveWants: true },
          );
        } catch {
          return 'Scoped fixture read refused.';
        }
      },
    });
    const checker = checkerOf(() => ({ result: 'allow' }));
    enrollInnerArtifactStore(store, {
      checker,
      parent,
      inner: child,
      generation: () => generation,
      read(scope, ref, _address, admitRead) {
        preparedReads++;
        inStoreAdmission = true;
        try {
          admitRead();
        } finally {
          inStoreAdmission = false;
        }
        issuedReads++;
        return store.get(scope, ref);
      },
    });
    const agent = Agent.create({
      model: 'mock',
      provider: mock({ replies: callThen() }),
      artifacts: store,
      permissionChecker: checker,
    })
      .tools([parent, child])
      .build();
    agent.on('agentfootprint.permission.check', ({ payload }) => {
      if (payload.target !== 'read_fixture' || payload.capability !== 'tool_call') return;
      toolChecks++;
      if (edge === 'body entry' && toolChecks === 2) {
        // The gate checks on return, the caller checks its admission, then the
        // dispatcher checks at the exact handoff to the bound executable.
        afterFinalPermission = 3;
      }
    });
    try {
      expect(await agent.run({ message: 'Run the scoped fixture.', identity })).toBe('done');
      expect({ preparedReads, retirementCount }).toEqual({
        preparedReads: 1,
        retirementCount: retired,
      });
      expect({ issuedReads, bodyEntries }).toEqual({ issuedReads: reads, bodyEntries: entries });
      expect(rows(agent)).toMatchObject([{ toolName: 'read_fixture', entered: entries === 1 }]);
    } finally {
      await agent.shutdown();
    }
  },
);

it.each(['allow', 'deny'] as const)(
  'preserves %s permission for a model-only constrained tool beside a scoped inner read',
  async (decision) => {
    const identity = { conversationId: 'ha3-ha5-fixture' };
    const store = inMemoryArtifacts();
    const { meta } = await store.put(identity, {
      kind: 'fixture/data',
      mediaType: 'text/plain',
      data: 'sample',
    });
    const inputSchema = {
      type: 'object',
      properties: { item: { type: 'string' } },
      required: ['item'],
    };
    const counts = {
      constraintRead: 0,
      constraintAdmit: 0,
      constrained: 0,
      scopedRead: 0,
      scoped: 0,
    };
    const constrained = withInitialArgumentConstraint(
      defineTool({
        name: 'model_only',
        description: 'Uses a model-call-only argument rule.',
        inputSchema,
        execute: () => {
          counts.constrained++;
          return 'constrained body';
        },
      }),
      {
        sourceId: 'fixture',
        argument: 'item',
        read() {
          counts.constraintRead++;
          return { revision: 'one', allowed: ['sample'] };
        },
        admit(_row, digest) {
          counts.constraintAdmit++;
          return digest;
        },
      },
    );
    const leaf = defineTool({
      name: 'scoped_reader',
      description: 'Reads one scoped ticket.',
      inputSchema,
      wants: { item: 'fixture/data' },
      execute: () => {
        counts.scoped++;
        return 'scoped body';
      },
    });
    const parent = defineTool({
      name: 'compose',
      description: 'Calls both registered tools.',
      async execute(_args, ctx) {
        try {
          await ctx.tools!.call('model_only', { item: 'sample' });
        } catch {
          // The other call has its own admission.
        }
        return ctx.tools!.call('scoped_reader', { item: meta.ref }, { resolveWants: true });
      },
    });
    const checker = checkerOf(({ target }) => ({
      result: target === 'model_only' ? decision : 'allow',
    }));
    const grant = {};
    enrollInnerArtifactStore(store, {
      checker,
      parent,
      inner: leaf,
      generation: () => grant,
      read(scope, ref, _address, admitRead) {
        admitRead();
        counts.scopedRead++;
        return store.get(scope, ref);
      },
    });
    const agent = Agent.create({
      model: 'mock',
      provider: mock({ replies: callThen() }),
      artifacts: store,
      permissionChecker: checker,
    })
      .tools([parent, constrained, leaf])
      .build();
    try {
      expect(await agent.run({ message: 'Run both local cases.', identity })).toBe('done');
      expect(checker.requests.filter(({ target }) => target === 'model_only')).toMatchObject([
        { capability: 'tool_call', context: { item: 'sample' } },
      ]);
      expect(counts).toEqual({
        constraintRead: 0,
        constraintAdmit: 0,
        constrained: 0,
        scopedRead: 1,
        scoped: 1,
      });
      expect(rows(agent)).toMatchObject([
        {
          toolName: 'model_only',
          entered: false,
          ended: 'refused',
          refusedBy: decision === 'deny' ? 'permission' : 'dispatch',
        },
        {
          toolName: 'scoped_reader',
          entered: true,
          ended: 'returned',
          artifactReads: { issued: 1, returned: 1, redeemed: 1 },
        },
      ]);
    } finally {
      await agent.shutdown();
    }
  },
);
