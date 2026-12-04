import { expect, it, vi } from 'vitest';
import { Agent, defineTool, inMemoryArtifacts } from '../../../src/index.js';
import { mock } from '../../../src/llm-providers.js';
import { recordRun } from '../../../src/observe.js';
import { enrollInnerArtifactStore } from '../../../src/doors/hosting.js';
import { prepareTrialAdmission } from '../../../src/core/agent/innerArtifactTrial/admission.js';
import type { InnerOccurrenceAddress } from '../../../src/lib/callOccurrence.js';
import { innerAddressOf } from '../../../src/lib/innerOccurrence.js';

const cases = [
  { name: 'same provider ID twice', reads: 1, probes: 1, redeemed: 1, entries: 1 },
  { name: 'current', reads: 1, probes: 1, redeemed: 1, entries: 1 },
  { name: 'stale', reads: 1, probes: 1, redeemed: 0, entries: 0 },
  { name: 'already denied', reads: 0, probes: 0, redeemed: 0, entries: 0 },
  { name: 'retired while store is pending', reads: 1, probes: 0, redeemed: 0, entries: 0 },
  { name: 'permission denied after read', reads: 1, probes: 0, redeemed: 0, entries: 0 },
  { name: 'lease retired while observer is pending', reads: 1, probes: 1, redeemed: 0, entries: 0 },
  { name: 'permission denied at entry', reads: 1, probes: 1, redeemed: 1, entries: 0 },
  { name: 'ordinary value', reads: 1, probes: 0, redeemed: 1, entries: 1 },
] as const;

it.each(cases)('observes the enrolled inner occurrence: $name', async (testCase) => {
  const { name } = testCase;
  const scope = { conversationId: 'example', tenant: 'tenant', principal: 'reader' };
  const owner = inMemoryArtifacts();
  const { meta } = await owner.put(scope, {
    data: 'fixture',
    kind: 'sample',
    mediaType: 'text/plain',
    ...(name !== 'ordinary value' && { pointer: { version: 1 as const, resourceId: 'sample' } }),
  });
  // The only authorized read is the one the enrolled host acknowledges.
  const store = {
    ...owner,
    get: vi.fn(owner.get.bind(owner)),
    list: vi.fn(owner.list.bind(owner)),
  };
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const generation = {};
  let leaseCurrent = true;
  let permitted = name !== 'already denied';
  const issued: InnerOccurrenceAddress[] = [];
  const authorities: InnerOccurrenceAddress[] = [];
  const observed: { ref: string; scope: unknown; address: InnerOccurrenceAddress | undefined }[] =
    [];
  const payloads: unknown[] = [];
  const inner = defineTool({
    name: 'read_item',
    description: 'Read a sample.',
    inputSchema: { type: 'object', properties: { item: { type: 'string' } }, required: ['item'] },
    wants: { item: 'sample' },
    execute(args) {
      payloads.push(args.item);
      return 'done';
    },
  });
  const parent = defineTool({
    name: 'compose',
    description: 'Read one sample.',
    async execute(_, ctx) {
      try {
        return await ctx.tools!.call('read_item', { item: meta.ref }, { resolveWants: true });
      } catch {
        return 'refused';
      }
    },
  });
  const checker = {
    name: 'fixture',
    check: (request: { target?: string }) => ({
      result: request.target === 'read_item' && !permitted ? ('deny' as const) : ('allow' as const),
    }),
  };
  enrollInnerArtifactStore(store, {
    checker,
    parent,
    inner,
    generation(address, requestedScope, tool) {
      authorities.push(address);
      return leaseCurrent &&
        tool === inner &&
        requestedScope.conversationId === scope.conversationId
        ? generation
        : undefined;
    },
    async read(requestedScope, ref, address, admit) {
      admit();
      issued.push(address);
      const value = await owner.get(requestedScope, ref);
      if (name === 'retired while store is pending' || name === 'permission denied after read') {
        started.resolve();
        await release.promise;
      }
      return value;
    },
  });
  const parentCall = { id: 'same', name: 'compose', args: {} };
  const calls = name === 'same provider ID twice' ? [parentCall, { ...parentCall }] : [parentCall];
  const agent = Agent.create({
    model: 'fixture',
    provider: mock({
      replies: [{ toolCalls: calls }, { content: 'done' }],
    }),
    permissionChecker: checker,
    artifacts: {
      store,
      async pointerLiveness(request) {
        observed.push({ ref: request.ref, scope: request.scope, address: authorities.at(-1) });
        if (name === 'lease retired while observer is pending') {
          started.resolve();
          await release.promise;
        }
        if (name === 'permission denied at entry') permitted = false;
        return name === 'stale'
          ? { state: 'stale' }
          : { state: 'live', resourceId: request.pointer.resourceId };
      },
    },
  })
    .tools([parent, inner])
    .build();
  const recorder = recordRun(agent);
  try {
    const run = agent.run({ message: 'Read the sample.', identity: scope });
    if (
      name === 'retired while store is pending' ||
      name === 'permission denied after read' ||
      name === 'lease retired while observer is pending'
    ) {
      await Promise.race([
        started.promise,
        run.then(() => {
          throw Error('The expected operation never started');
        }),
      ]);
      if (name === 'permission denied after read') permitted = false;
      else leaseCurrent = false;
      release.resolve();
    }
    await run;
    const state = JSON.parse(JSON.stringify(recorder.toRecording().snapshot.sharedState));
    expect(state.innerToolCalls).toHaveLength(calls.length);
    expect(issued).toHaveLength(testCase.reads * calls.length);
    expect(observed).toHaveLength(testCase.probes * calls.length);
    for (const [index, row] of state.innerToolCalls.entries()) {
      expect(row.innerOccurrence.ordinal).toBe(1);
      if (issued[index]) expect(issued[index]).toEqual(row.innerOccurrence);
      if (observed[index]) {
        expect(observed[index].ref).toBe(meta.ref);
        expect(observed[index].scope).toEqual(scope);
        expect(observed[index].address).toBe(issued[index]);
      }
      expect(row.artifactReads).toEqual({
        issued: testCase.reads,
        returned: testCase.reads,
        redeemed: testCase.redeemed,
      });
      expect(row.entered).toBe(testCase.entries === 1);
      if (name === 'permission denied after read' || name === 'permission denied at entry')
        expect(row.refusedBy).toBe('permission');
    }
    if (calls.length === 2)
      expect(issued[0].callOccurrenceKey).not.toEqual(issued[1].callOccurrenceKey);
    expect(payloads).toEqual(Array(testCase.entries * calls.length).fill('fixture'));
    expect(store.get).not.toHaveBeenCalled();
    expect(store.list).not.toHaveBeenCalled();
  } finally {
    release.resolve();
    recorder.stop();
    await agent.shutdown();
  }
});

it('rechecks the enrolled generation at observer entry after an affirmative permission reply', async () => {
  const scope = { conversationId: 'entry-test' };
  const store = inMemoryArtifacts();
  const { meta } = await store.put(scope, {
    kind: 'sample',
    mediaType: 'text/plain',
    data: 'sample',
    pointer: { version: 1, resourceId: 'sample' },
  });
  const inner = defineTool({
    name: 'read_item',
    description: 'Read the sample.',
    inputSchema: { type: 'object', properties: { item: { type: 'string' } } },
    wants: { item: 'sample' },
    execute: () => 'done',
  });
  const generation = {};
  let current: object | undefined = generation;
  const observer = vi.fn(() => ({ state: 'live' as const, resourceId: 'sample' }));
  const parent = {
    runId: 'fixture-native-run',
    callOccurrenceKey: [1, 2, 3, 4, 0] as const,
    entered: () => 0,
    host: {
      parent: inner,
      inner,
      checker: { name: 'fixture', check: () => ({ result: 'allow' as const }) },
      generation: () => current,
      read(s: typeof scope, ref: string, _address: InnerOccurrenceAddress, admit: () => void) {
        admit();
        return store.get(s, ref);
      },
    },
  };
  const trial = prepareTrialAdmission(
    { parent, scope, isCurrentRun: () => true, pointerLiveness: observer },
    inner,
    innerAddressOf(parent, 1),
    () => {},
  );
  const permission = vi.fn(async () => {
    current = undefined;
  });
  await expect(trial.redeem({ item: meta.ref }, permission)).rejects.toThrow();
  expect(permission).toHaveBeenCalledOnce();
  expect(observer).not.toHaveBeenCalled();
  expect(trial.readCounts()).toEqual({ issued: 1, returned: 1, redeemed: 0 });
});
