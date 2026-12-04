import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Agent, allow, defineTool, inMemoryArtifacts } from '../../../src/index.js';
import { mock } from '../../../src/llm-providers.js';
import { recordRun } from '../../../src/observe.js';
import { enrollInnerArtifactStore } from '../../../src/doors/hosting.js';
import { withInitialArgumentConstraint } from '../../../src/doors/security.js';
import { SHOWN_ARGS } from '../../../src/core/toolShownArgs.js';
import type { InnerToolCallRow } from '../../../src/core/agent/innerToolCalls.js';
import type { InnerOccurrenceAddress } from '../../../src/lib/callOccurrence.js';
import type { LLMMessage } from '../../../src/provider-contract/types.js';
import { extractSequenceForPolicy } from '../../../src/security/extractSequence.js';
import { checkerOf } from './fixtures/innerCalls.js';

type Mode =
  | 'deny'
  | 'deny-capability'
  | 'deny-final'
  | 'stable'
  | 'capability'
  | 'read-late-second'
  | 'missing-ack'
  | 'read-late'
  | 'read-edge'
  | 'read-failure'
  | 'record'
  | 'throw'
  | 'unknown'
  | 'no-option'
  | 'ordinary'
  | 'miss'
  | 'rewrite'
  | 'same-id';

async function run(mode: Mode, withArgumentConstraint = false) {
  const raw = inMemoryArtifacts();
  const identity = { tenant: 'test', principal: 'owner', conversationId: 'ha3-private-control' };
  const first = (
    await raw.put(identity, {
      kind: 'fixture/data',
      data: ['private-payload-alpha'],
      mediaType: 'application/json',
    })
  ).meta.ref;
  const second = (
    await raw.put(identity, {
      kind: 'fixture/data',
      data: ['private-payload-beta'],
      mediaType: 'application/json',
    })
  ).meta.ref;
  const other = (
    await raw.put(
      { ...identity, conversationId: 'different' },
      {
        kind: 'fixture/data',
        data: ['private-payload-other'],
        mediaType: 'application/json',
      },
    )
  ).meta.ref;
  const observations = {
    preparedReads: 0,
    issuedReads: 0,
    settledReads: 0,
    listRequests: 0,
    genericReads: 0,
  };
  const admissions: InnerOccurrenceAddress[] = [];
  const entries: unknown[] = [];
  let middlewareCount = 0;
  const told: string[] = [];
  let generation = {};
  const rotate = () => {
    generation = {};
  };
  let toolChecks = 0;
  const checker = {
    ...checkerOf(async (req) => {
      if (req.target === 'scoped_leaf') {
        if (req.capability === 'tool_call') toolChecks++;
        if (
          (mode === 'deny' && req.capability === 'tool_call') ||
          (mode === 'deny-capability' && req.capability === 'external_net') ||
          (mode === 'deny-final' && req.capability === 'tool_call' && toolChecks === 2)
        ) {
          return { result: 'deny', rationale: 'fixture permission' };
        }
      }
      if (
        req.target === 'scoped_leaf' &&
        req.capability === 'external_net' &&
        mode === 'capability'
      ) {
        await Promise.resolve();
        rotate();
        rotate();
      }
      return { result: 'allow' };
    }),
    governs: ['external_net'] as const,
  };
  const store = {
    ...raw,
    get: async (...args: Parameters<typeof raw.get>) => {
      observations.genericReads++;
      return raw.get(...args);
    },
    list: async (...args: Parameters<typeof raw.list>) => {
      observations.listRequests++;
      return raw.list(...args);
    },
  };
  const leaf = {
    ...defineTool({
      name: 'scoped_leaf',
      description: 'Receives the authorized fixture payload.',
      capabilities: ['external_net'],
      inputSchema: {
        type: 'object',
        properties: { dataset: { type: 'string' }, extra: { type: 'string' } },
        required: ['dataset'],
      },
      wants: { dataset: 'fixture/data', extra: 'fixture/data' },
      execute: (args, ctx) => {
        entries.push({ args, tickets: Object.keys(ctx.wanted ?? {}) });
        if (mode === 'throw') throw new Error('fixture tool failed after entry');
        return 'fixture body entered';
      },
    }),
    [SHOWN_ARGS]: (args: Record<string, unknown>) => {
      if (mode === 'record') rotate();
      return args;
    },
  };
  const constraintCallbacks: string[] = [];
  const constrained = withInitialArgumentConstraint(
    defineTool({
      name: 'constrained_leaf',
      description: 'Constrained inert lookup.',
      inputSchema: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'] },
      execute: () => {
        constraintCallbacks.push('entered');
        return 'unexpected';
      },
    }),
    {
      sourceId: 'synthetic',
      argument: 'key',
      read: () => {
        constraintCallbacks.push('read');
        return { revision: 'r1', allowed: ['fixture'] };
      },
      admit: (_row, digest) => {
        constraintCallbacks.push('admit');
        return digest;
      },
    },
  );
  const peer = defineTool({
    name: 'plain_leaf',
    description: 'Ordinary inner tool.',
    execute: () => 'ordinary',
  });
  const shell = defineTool({
    name: 'compose_artifact',
    description: 'Composes a declared fixture artifact.',
    execute: async ({ payload }, ctx) => {
      if (mode === 'ordinary') return ctx.tools!.call('plain_leaf', {});
      try {
        const args =
          mode === 'miss'
            ? { dataset: other }
            : mode === 'same-id'
            ? { dataset: payload }
            : { dataset: first, extra: second };
        const result = await ctx.tools!.call(
          'scoped_leaf',
          args,
          mode === 'no-option' ? undefined : { resolveWants: true },
        );
        told.push(String(result));
      } catch (err) {
        told.push(String(err));
      }
      if (mode === 'same-id') await ctx.tools!.call('plain_leaf', {});
      if (withArgumentConstraint)
        await expect(ctx.tools!.call('constrained_leaf', { key: 'fixture' })).rejects.toThrow(
          'Tool argument admission is unavailable.',
        );
      return 'outer completed';
    },
  });
  if (mode !== 'unknown' && mode !== 'no-option' && mode !== 'ordinary') {
    enrollInnerArtifactStore(store, {
      checker,
      parent: shell,
      inner: leaf,
      generation: (_address, scope, tool) =>
        scope.conversationId === identity.conversationId &&
        scope.principal === identity.principal &&
        scope.tenant === identity.tenant &&
        tool === leaf
          ? generation
          : undefined,
      read: async (scope, ref, address, admitRead) => {
        observations.preparedReads++;
        await Promise.resolve();
        if (mode === 'read-edge') rotate();
        if (mode === 'missing-ack') return null;
        admitRead();
        observations.issuedReads++;
        admissions.push(address);
        const result = await raw.get(scope, ref);
        observations.settledReads++;
        if (mode === 'read-late' || (mode === 'read-late-second' && observations.issuedReads === 2))
          rotate();
        if (mode === 'read-failure') throw new Error('private-payload-host-error');
        return result;
      },
    });
  }
  const calls = [{ id: 'repeat', name: 'compose_artifact', args: { payload: first } }];
  const marker = defineTool({
    name: 'verify_after',
    description: 'Verify recorded order.',
    execute: () => 'verified',
  });
  if (mode === 'same-id')
    calls.push({ id: 'repeat', name: 'compose_artifact', args: { payload: second } });
  const builder = Agent.create({
    provider: mock({
      replies: [
        { toolCalls: calls },
        ...(mode === 'same-id'
          ? [{ toolCalls: [{ id: 'verify', name: 'verify_after', args: {} }] }]
          : []),
        { content: 'done' },
      ],
    }),
    model: 'mock',
    permissionChecker: checker,
    artifacts: store,
  }).tools([leaf, peer, shell, marker, ...(withArgumentConstraint ? [constrained] : [])]);
  if (mode === 'rewrite')
    builder.toolMiddleware({
      name: 'rewrite-scoped-reference',
      onToolCall: (call) => {
        if (call.toolName !== 'scoped_leaf') return allow();
        middlewareCount++;
        return allow({ dataset: second }, 'Use the replacement fixture ticket.');
      },
    });
  const agent = builder.build();
  const decisions: import('../../../src/events/payloads/access.js').PermissionCheckPayload[] = [];
  agent.on('agentfootprint.permission.check', (event) => decisions.push(event.payload));
  const recorder = recordRun(agent);
  try {
    expect(await agent.run({ message: 'Run an inert comparison.', identity })).toBe('done');
    const recording = recorder.toRecording();
    const savedDecisions = JSON.parse(JSON.stringify(recording.events))
      .filter((event: { type: string }) => event.type === 'agentfootprint.permission.check')
      .map((event: { payload: (typeof decisions)[number] }) => event.payload);
    expect(savedDecisions).toEqual(decisions);
    const state = recording.snapshot.sharedState as {
      history: LLMMessage[];
      innerToolCalls: InnerToolCallRow[];
    };
    const evidence = {
      observations,
      admissionAddresses: admissions,
      told,
      recorded: JSON.parse(JSON.stringify(state.innerToolCalls)) as InnerToolCallRow[],
      decisions: savedDecisions as typeof decisions,
      toolHistory: state.history.filter((m) => m.role === 'tool'),
      middlewareCount,
      liveSequence: checker.requests.find(({ target }) => target === 'verify_after')?.sequence,
      policyInputs: checker.requests
        .filter(({ target, capability }) => target === 'scoped_leaf' && capability === 'tool_call')
        .flatMap((r) => (r.context ? [r.context] : [])),
    };
    expect(JSON.stringify(evidence)).not.toContain('private-payload-');
    return { ...evidence, entries, state, first, second, constraintCallbacks };
  } finally {
    recorder.stop();
    await agent.shutdown();
  }
}

describe('private qualified inner artifact redemption through the native Agent', () => {
  it('redeems exactly two refs at the scoped effect boundary and enters once', async () => {
    const result = await run('stable');
    expect(result.observations).toEqual({
      preparedReads: 2,
      issuedReads: 2,
      settledReads: 2,
      listRequests: 0,
      genericReads: 0,
    });
    expect(result.entries).toEqual([
      {
        args: { dataset: ['private-payload-alpha'], extra: ['private-payload-beta'] },
        tickets: ['dataset', 'extra'],
      },
    ]);
    expect(result.told).toEqual(['fixture body entered']);
    expect(result.toolHistory[0]?.innerOccurrenceReceipt?.entered).toBe(1);
    expect(result.admissionAddresses[0]).toEqual(
      result.toolHistory[0]?.calls?.[0]?.innerOccurrence,
    );
  });

  it.each([
    ['capability', 0, 0],
    ['read-late', 1, 1],
    ['read-edge', 1, 0],
    ['read-failure', 1, 1],
    ['record', 2, 2],
    ['unknown', 0, 0],
    ['no-option', 0, 0],
    ['miss', 1, 1],
  ] as const)(
    'refuses the %s case without later reads, inventory hints or body entry',
    async (mode, prepared, issued) => {
      const result = await run(mode);
      expect(result.observations).toMatchObject({
        preparedReads: prepared,
        issuedReads: issued,
        settledReads: issued,
        listRequests: 0,
        genericReads: 0,
      });
      expect(result.entries).toHaveLength(0);
      expect(result.told[0]).toMatch(/not resolve refs|authority|unavailable|gate gave no answer/i);
    },
  );

  it('records an ordinary inner permission decision without a native inner address', async () => {
    const { decisions, recorded } = await run('ordinary');
    const checks = decisions.filter(({ target }) => target === 'plain_leaf');
    expect(checks).toHaveLength(1);
    expect(checks[0]).toMatchObject({
      capability: 'tool_call',
      result: 'allow',
      toolCallId: 'repeat#inner-1',
    });
    expect(checks[0]).not.toHaveProperty('innerOccurrence');
    expect(recorded).toMatchObject([{ toolName: 'plain_leaf', entered: true }]);
  });

  it('joins each recorded permission and capability decision to one native inner row', async () => {
    const { decisions, recorded, admissionAddresses } = await run('same-id');
    const checks = decisions.filter((row) => row.target === 'scoped_leaf');
    expect(checks).toHaveLength(8);
    expect(admissionAddresses).toHaveLength(2);
    for (const event of checks) {
      expect(event.toolCallId).toBe('repeat#inner-1');
      expect(
        recorded.filter(
          (row) =>
            row.innerOccurrence &&
            JSON.stringify(row.innerOccurrence) === JSON.stringify(event.innerOccurrence),
        ),
      ).toHaveLength(1);
    }
    for (const address of admissionAddresses) {
      expect(
        checks
          .filter((row) => JSON.stringify(row.innerOccurrence) === JSON.stringify(address))
          .map((row) => row.capability),
      ).toEqual(['tool_call', 'external_net', 'tool_call', 'external_net']);
    }
    const siblingChecks = decisions.filter((row) => row.target === 'plain_leaf');
    expect(siblingChecks).toHaveLength(2);
    for (const event of siblingChecks) {
      expect(event.innerOccurrence?.ordinal).toBe(2);
    }
  });
  it.each(['deny', 'deny-capability', 'deny-final'] as const)(
    'records the %s decision beside its refused inner row',
    async (mode) => {
      const { decisions, recorded, entries } = await run(mode);
      const denied = decisions.filter((event) => event.result === 'deny');
      expect(denied).toHaveLength(1);
      expect(denied[0]?.innerOccurrence).toEqual(recorded[0]?.innerOccurrence);
      expect(entries).toHaveLength(0);
    },
  );
  it.each([
    ['stable', 2, 2, 2],
    ['read-edge', 0, 0, 0],
    ['read-late', 1, 1, 0],
    ['read-late-second', 2, 2, 1],
    ['missing-ack', 0, 0, 0],
    ['read-failure', 1, 0, 0],
    ['miss', 1, 1, 0],
    ['record', 2, 2, 2],
    ['deny', 0, 0, 0],
    ['deny-final', 2, 2, 2],
  ] as const)(
    'saves bounded issued, returned and redeemed counts for %s',
    async (mode, issued, returned, redeemed) => {
      const { recorded, toolHistory } = await run(mode);
      const row = recorded[0]!;
      expect(row.artifactReads).toEqual({ issued, returned, redeemed });
      expect(row.innerOccurrence?.callOccurrenceKey).toEqual(toolHistory[0]?.callOccurrenceKey);
      if (mode === 'missing-ack' || mode === 'read-late-second') expect(row.entered).toBe(false);
      if (row.entered) expect(toolHistory[0]?.calls?.[0]?.artifactReads).toEqual(row.artifactReads);
    },
  );
  it('counts a throwing executable as one body entry', async () => {
    const result = await run('throw');
    expect(result.entries).toHaveLength(1);
    expect(result.recorded).toMatchObject([{ entered: true, ended: 'threw' }]);
  });

  it('reauthorizes rewritten refs and does not run middleware a second time', async () => {
    const result = await run('rewrite');
    expect(result.observations.issuedReads).toBe(1);
    expect(result.middlewareCount).toBe(1);
    expect(result.entries).toEqual([
      { args: { dataset: ['private-payload-beta'] }, tickets: ['dataset'] },
    ]);
    expect(result.policyInputs).toEqual([
      { dataset: result.first, extra: result.second },
      { dataset: result.second },
      { dataset: result.second },
    ]);
  });

  it('shares the native occurrence with HA5 refusals without widening artifact admission', async () => {
    const result = await run('same-id', true);
    expect(result.constraintCallbacks).toEqual([]);
    expect(result.observations).toMatchObject({ issuedReads: 2, settledReads: 2, genericReads: 0 });
    expect(result.entries).toHaveLength(2);
    const parents = result.toolHistory.slice(0, 2);
    for (const [index, parent] of parents.entries()) {
      const rows = result.recorded.filter(
        (row) =>
          JSON.stringify(row.innerOccurrence?.callOccurrenceKey) ===
          JSON.stringify(parent.callOccurrenceKey),
      );
      expect(rows.map((row) => [row.innerOccurrence?.ordinal, row.toolName, row.ended])).toEqual([
        [1, 'scoped_leaf', 'returned'],
        [2, 'plain_leaf', 'returned'],
        [3, 'constrained_leaf', 'refused'],
      ]);
      expect(rows[2]?.argumentAdmissionRefusal).toBe('inner-call');
      expect(result.admissionAddresses[index]).toEqual(rows[0]?.innerOccurrence);
      expect(parent.calls?.map((row) => row.innerOccurrence?.ordinal)).toEqual([1, 2]);
      expect(parent.innerOccurrenceReceipt?.entered).toBe(2);
    }
  });

  it('keeps the artifact door closed with HA5 alone and no enrolled artifact host', async () => {
    const result = await run('unknown', true);
    expect(result.observations).toMatchObject({
      preparedReads: 0,
      issuedReads: 0,
      settledReads: 0,
      genericReads: 0,
    });
    expect(result.entries).toEqual([]);
    expect(result.constraintCallbacks).toEqual([]);
    expect(
      result.recorded.map((row) => [
        row.innerOccurrence?.ordinal,
        row.toolName,
        row.ended,
        row.argumentAdmissionRefusal,
      ]),
    ).toEqual([
      [1, 'scoped_leaf', 'refused', undefined],
      [2, 'constrained_leaf', 'refused', 'inner-call'],
    ]);
  });

  it('binds ordinary and opted-in inner calls to distinct native parents despite identical provider IDs', async () => {
    const { state, recorded, toolHistory, first, second, liveSequence } = await run('same-id');
    expect(recorded).toHaveLength(4);
    expect(liveSequence?.filter((row) => row.inner).map((row) => row.args)).toEqual([
      { dataset: first },
      {},
      { dataset: second },
      {},
    ]);
    const [left, right] = toolHistory;
    expect(left?.callOccurrenceKey).not.toEqual(right?.callOccurrenceKey);
    expect(left?.calls?.map((r) => [r.innerOccurrence?.ordinal, r.args])).toEqual([
      [1, { dataset: first }],
      [2, {}],
    ]);
    expect(right?.calls?.map((r) => [r.innerOccurrence?.ordinal, r.args])).toEqual([
      [1, { dataset: second }],
      [2, {}],
    ]);
    expect(JSON.stringify(left?.innerOccurrenceReceipt?.callOccurrenceKey)).toBe(
      JSON.stringify(left?.callOccurrenceKey),
    );
    expect(JSON.stringify(right?.innerOccurrenceReceipt?.callOccurrenceKey)).toBe(
      JSON.stringify(right?.callOccurrenceKey),
    );

    const scratch = mkdtempSync(join(tmpdir(), 'agentfootprint-ha3-'));
    let reopened: LLMMessage[];
    try {
      const file = join(scratch, 'recorded-history.json');
      writeFileSync(file, JSON.stringify(state.history));
      reopened = JSON.parse(readFileSync(file, 'utf8')) as LLMMessage[];
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
    const policy = (history: LLMMessage[]) =>
      extractSequenceForPolicy(history, 1, (call) => call.args);
    expect(
      policy(reopened)
        .filter((row) => row.inner)
        .map((row) => row.args),
    ).toEqual([{ dataset: first }, {}, { dataset: second }, {}]);
    const leftIndex = reopened.findIndex((row) => row.role === 'tool');
    if (leftIndex < 0) throw new Error('missing enrolled result');
    const { calls: _withheld, ...withheld } = reopened[leftIndex]!;
    expect(() => policy(reopened.with(leftIndex, withheld))).toThrow('earlier inner call');
    const reordered = reopened.with(leftIndex, right!).with(leftIndex + 1, left!);
    expect(policy(reordered)).toEqual(policy(reopened));
    const duplicate = { ...left, calls: [left?.calls?.[0], left?.calls?.[0]] } as LLMMessage;
    expect(() => policy(reopened.with(leftIndex, duplicate))).toThrow('earlier inner call');
    const crossed = { ...left, calls: right?.calls } as LLMMessage;
    expect(() => policy(reopened.with(leftIndex, crossed))).toThrow('earlier inner call');
    const proposalAt = reopened.findIndex((row) => row.toolCalls?.length === 2);
    const proposal = reopened[proposalAt]!;
    const [a, b] = proposal.toolCalls!;
    const ambiguous = {
      ...proposal,
      toolCalls: [a!, { ...b!, callOccurrenceKey: a!.callOccurrenceKey }],
    };
    // Only the first reply is present, so a later unmatched reply cannot mask an ambiguous join.
    expect(() => policy(reopened.slice(0, leftIndex + 1).with(proposalAt, ambiguous))).toThrow(
      'earlier inner call',
    );
    const { innerOccurrenceReceipt: _legacy, ...omitted } = withheld;
    expect(policy(reopened.with(leftIndex, omitted)).filter((row) => row.inner)).toHaveLength(2);
  });
});

it('keeps the callback-capable unsettled observer after actual entry', async () => {
  const { agentToolDispatch } = await import('../../../src/core/agent/toolDispatch.js');
  const identity = { conversationId: 'fixture-dispatch-edge' };
  const store = inMemoryArtifacts();
  const ticket = await store.put(identity, {
    kind: 'fixture/data',
    data: [1],
    mediaType: 'application/json',
  });
  let generation = {};
  const original = generation;
  const timeline: string[] = [];
  const target = defineTool({
    name: 'entry_target',
    description: 'A synthetic fixture for the final synchronous edge.',
    inputSchema: {
      type: 'object',
      properties: { dataset: { type: 'string' } },
      required: ['dataset'],
    },
    wants: { dataset: 'fixture/data' },
    execute: () => {
      timeline.push(generation === original ? 'entered-current' : 'entered-retired');
      return 'fixture';
    },
  });
  const toolDispatch = agentToolDispatch({
    outerToolCallId: 'fixture',
    lookup: () => target,
    gates: { permission: async () => ({ kind: 'allow' }) },
    innerContext: () => ({} as never),
    record: (facts) => {
      if (facts.ended !== 'unsettled') return;
      timeline.push('observer-retired');
      generation = {};
    },
    artifactTrial: {
      scope: identity,
      isCurrentRun: () => true,
      parent: {
        runId: 'fixture',
        callOccurrenceKey: [1, 2, 3, 4, 0],
        entered: () => timeline.filter((event) => event.startsWith('entered-')).length,
        host: {
          checker: checkerOf(() => ({ result: 'allow' })),
          parent: target,
          inner: target,
          generation: () => generation,
          async read(scope, ref, _address, assertCurrent) {
            assertCurrent();
            return store.get(scope, ref);
          },
        },
      },
    },
  });
  expect(
    await toolDispatch.call('entry_target', { dataset: ticket.meta.ref }, { resolveWants: true }),
  ).toBe('fixture');
  expect(timeline).toEqual(['entered-current', 'observer-retired']);
});
