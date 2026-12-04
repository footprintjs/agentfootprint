import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  Agent,
  RunCheckpointError,
  Sequence,
  defineTool,
  isCheckInPause,
  isSaidByPerson,
  checkInApproved,
  readTurnResourceCatalog,
  type TurnResourceCatalog,
} from '../../../src/index.js';
import {
  defineMemory,
  MEMORY_TYPES,
  MEMORY_STRATEGIES,
  InMemoryStore,
} from '../../../src/doors/memory.js';
import { recordRun } from '../../../src/doors/observe.js';
import { BreakpointCacheStrategy } from '../../../src/cache/strategies/BreakpointCacheStrategy.js';
import { model, identity, fixture } from './BedrockProvider.turnCatalog.fixture.js';
import type { BedrockConverseCommand } from '../../../src/adapters/llm/BedrockProvider/types.js';

describe('turn-start catalog at the native SDK commands', () => {
  it('captures once, appends after the cacheable prompt and files both ordinary Bedrock sends', async () => {
    const f = fixture();
    const a = f.agent();
    await expect(a.run({ message: 'hello', identity })).resolves.toBe('done');
    expect(f.port.capture).toHaveBeenCalledTimes(1);
    expect(f.commands.map((c) => c.name)).toEqual(['ConverseStream', 'Converse']);
    for (const { body } of f.commands) {
      expect(body.messages.at(-1)).toEqual({
        role: 'user',
        content: [{ text: expect.stringContaining('"ref":"East"') }],
      });
      expect(JSON.stringify(body.messages.slice(0, -1))).not.toContain('East');
    }
    const saved = a.checkpoint()!;
    const proof = a.getLastSnapshot()?.sharedState?.turnCatalogAttempts;
    const frame = f.commands[0].body.messages.at(-1)!.content[0] as { text: string };
    expect(isSaidByPerson({ role: 'user', content: frame.text })).toBe(false);
    expect(isSaidByPerson({ role: 'user', content: frame.text.split('\n')[0]! })).toBe(true);
    expect(proof).toEqual(
      f.commands.map((c) => ({
        operation: c.name,
        status: 'response',
        index: c.body.messages.length - 1,
        frameSha256: createHash('sha256').update(frame.text).digest('hex'),
      })),
    );
    expect(JSON.stringify(saved)).not.toContain('East');
    expect(saved.turnCatalogCapture?.status).toBe('complete');
    expect(
      await readTurnResourceCatalog(saved.turnCatalogCapture!, f.port, identity),
    ).toMatchObject({ rows: [{ ref: 'East' }] });
    expect(
      await readTurnResourceCatalog(saved.turnCatalogCapture!, f.port, {
        ...identity,
        tenant: 'other',
      }),
    ).toEqual({ status: 'withheld' });
    f.change('West');
    await f.agent().run({ message: 'again', continueFrom: JSON.parse(JSON.stringify(saved)) });
    expect(f.port.capture).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(f.commands.at(-1)?.body)).toContain('West');
    expect(JSON.stringify(f.commands.at(-1)?.body)).not.toContain('East');
  });
  it('propagates the host abort to the enrolled SDK command and withholds fallback', async () => {
    const host = new AbortController();
    const f = fixture(() => host.abort(new Error('catalog run cancelled')));
    await expect(
      f.agent().run({ message: 'hello', identity }, { signal: host.signal }),
    ).rejects.toThrow();
    expect(f.commands.map((command) => command.name)).toEqual(['ConverseStream']);
    expect(f.sdkSignals).toHaveLength(1);
    expect(f.sdkSignals[0]?.aborted).toBe(true);
    expect(f.sdkSignals[0]?.reason).toBe(host.signal.reason);
  });
  it('anchors two fresh Agents against the same episodic store before enumerating', async () => {
    const f = fixture();
    const memory = defineMemory({
      id: 'history',
      type: MEMORY_TYPES.EPISODIC,
      strategy: { kind: MEMORY_STRATEGIES.WINDOW, size: 4 },
      store: new InMemoryStore(),
    });
    const make = () =>
      Agent.create({ provider: f.provider, model, turnResourceCatalog: f.port })
        .memory(memory)
        .build();
    await make().run({ message: 'first', identity });
    f.change('West');
    await make().run({ message: 'second', identity });
    expect(f.port.capture.mock.calls.map(([context]) => context.turn)).toEqual([1, 2]);
    expect(JSON.stringify(f.commands.at(-1)?.body)).toContain('West');
    expect(JSON.stringify(f.commands.at(-1)?.body)).not.toContain('East');
  });
  it('passes no catalog data to cache preparation and keeps the actual breakpoint before the frame', async () => {
    const f = fixture();
    const seen: string[] = [];
    const original = BreakpointCacheStrategy.prototype.prepareRequest;
    const spy = vi
      .spyOn(BreakpointCacheStrategy.prototype, 'prepareRequest')
      .mockImplementation(function (...args) {
        seen.push(JSON.stringify(args[0]));
        return original.apply(this, args);
      });
    try {
      await Agent.create({ provider: f.provider, model, turnResourceCatalog: f.port })
        .system('cached', { cache: 'always' })
        .build()
        .run('read');
      expect(seen.length).toBeGreaterThan(0);
      expect(seen.join('')).not.toContain('East');
      expect(f.commands[0].body.system?.some((block) => 'cachePoint' in block)).toBe(true);
      expect(f.commands[0].body.messages.at(-1)?.content).toEqual([
        { text: expect.stringContaining('East') },
      ]);
    } finally {
      spy.mockRestore();
    }
    const prepareRequest = vi.fn();
    expect(() =>
      Agent.create({
        provider: f.provider,
        model,
        turnResourceCatalog: f.port,
        cacheStrategy: {
          name: 'breakpoints',
          prepareRequest,
          readCacheMetrics: () => undefined,
        } as never,
      }).build(),
    ).toThrow(/qualified/);
    expect(prepareRequest).not.toHaveBeenCalled();
  });
  it('keeps a covered capture out of saved readers including with a live storage grant', async () => {
    const f = fixture();
    const a = f.agent();
    const recorder = recordRun(a);
    try {
      await a.run({ message: 'read', identity }, { redact: { keys: ['userMessage'] } });
      const capture = a.checkpoint()!.turnCatalogCapture!;
      expect(capture.retained).toBeUndefined();
      expect(await readTurnResourceCatalog(capture, f.port, identity)).toEqual({
        status: 'withheld',
      });
      expect(f.port.reopen).not.toHaveBeenCalled();
      expect(JSON.stringify(recorder.toRecording())).not.toContain('East');
    } finally {
      recorder.stop();
    }
  });
  it('rehydrates the original catalog on error retry and refuses changed private bytes', async () => {
    const f = fixture();
    const a = f.agent();
    await a.run({ message: 'read', identity });
    const saved = a.checkpoint()!;
    const retry = { ...saved, failurePoint: { iteration: 1, phase: 'llm-call' } };
    const next = f.agent();
    await next.resumeOnError(retry);
    expect(f.port.capture).toHaveBeenCalledTimes(1);
    expect(f.port.reopen).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(f.commands.at(-1)?.body)).toContain('East');
    const original = await f.port.reopen(saved.turnCatalogCapture!.address!);
    f.port.reopen.mockResolvedValue({
      ...original!,
      rows: [{ kind: 'dashboard', ref: 'changed' }],
    });
    await expect(f.agent().resumeOnError(retry)).rejects.toThrow(/Original catalog unavailable/);
  });
  it('refuses immutable signed replay before cache, recovery or commands when thinking is omitted', async () => {
    const f = fixture();
    const a = f.agent();
    await a.run({ message: 'read', identity });
    const saved = a.checkpoint()!;
    const digest = 'a'.repeat(64);
    const replay = {
      version: 1,
      protocol: 'anthropic-messages',
      id: 'signed',
      contentDigest: digest,
      stopReason: 'tool_use',
      layout: [{ type: 'thinking', index: 0 }],
      binding: {
        model: 'claude',
        salt: 'scope',
        system: 's',
        tools: 't',
        messages: 'm',
        priorThinking: [],
      },
    };
    const cp = {
      ...saved,
      history: [...saved.history, { role: 'assistant', content: '', replay }],
      requestReplay: [
        { id: 'signed', contentDigest: digest, libraryMessages: [], toolProjections: [] },
      ],
    };
    const spy = vi.spyOn(BreakpointCacheStrategy.prototype, 'prepareRequest');
    try {
      await expect(f.agent().run({ message: 'continue', continueFrom: cp })).rejects.toThrow(
        /immutable signed/,
      );
      await expect(f.agent().resumeOnError(cp)).rejects.toThrow(/immutable signed/);
      expect(f.port.capture).toHaveBeenCalledTimes(1);
      expect(f.port.reopen).not.toHaveBeenCalled();
      expect(spy).not.toHaveBeenCalled();
      expect(f.commands).toHaveLength(2);
    } finally {
      spy.mockRestore();
    }
  });
  it('refuses the retained signed fixture with a pending prefix even if the cache marker would move', async () => {
    const { checkpoints, records } = JSON.parse(
      readFileSync(join(__dirname, '../../thinking/fixtures/replay-records.main.json'), 'utf8'),
    );
    const original = checkpoints[0].checkpoint;
    const pending = { ...original, history: original.history.slice(0, -1) };
    expect(pending.history[1].thinkingBlocks[0].signature).toBe('agent-sig-1');
    expect(
      records.some(
        (r: { request: { cacheMarkers?: unknown[] } }) => r.request.cacheMarkers?.length,
      ),
    ).toBe(true);
    const f = fixture();
    const next = Agent.create({ provider: f.provider, model, turnResourceCatalog: f.port })
      .system('new prefix', { cache: 'always' })
      .build();
    const spy = vi.spyOn(BreakpointCacheStrategy.prototype, 'prepareRequest');
    try {
      await expect(next.run({ message: 'continue', continueFrom: pending })).rejects.toThrow(
        /immutable signed/,
      );
      expect(f.port.capture).not.toHaveBeenCalled();
      expect(f.port.reopen).not.toHaveBeenCalled();
      expect(spy).not.toHaveBeenCalled();
      expect(f.commands).toHaveLength(0);
    } finally {
      spy.mockRestore();
    }
  });
  it('vetoes a command altered after preparation and a late SDK-entry revocation', async () => {
    const changed = fixture(undefined, 'done', false, (input) => {
      input.messages.at(-1)!.content.push({ cachePoint: { type: 'default' } });
    });
    await expect(changed.agent().run('read')).rejects.toThrow(/placement/);
    expect(changed.commands).toHaveLength(0);
    const late = fixture(undefined, 'done', false, () => late.revoke());
    await expect(late.agent().run('read')).rejects.toThrow(/withheld/);
    expect(late.commands).toHaveLength(0);
  });
  it('revalidates the constructed body, model and captured SDK method after host authorization on both operations', async () => {
    for (const target of ['ConverseStream', 'Converse']) {
      for (const change of ['frame', 'model', 'method']) {
        let input: BedrockConverseCommand | undefined;
        const replacement = vi.fn();
        const f = fixture(undefined, 'done', false, (body) => {
          input = body;
        });
        f.port.canServe = () => {
          if (input && (target === 'ConverseStream' || f.commands.length === 1)) {
            if (change === 'frame') input.messages.at(-1)!.content.push({ text: 'extra' });
            if (change === 'model') input.modelId = 'different-recipient';
            if (change === 'method') f.client.send = replacement;
          }
          return true;
        };
        await expect(f.agent().run({ message: 'read', identity })).rejects.toThrow(
          /catalog placement|command changed|SDK recipient/,
        );
        expect(f.commands.map((c) => c.name)).toEqual(
          target === 'ConverseStream' ? [] : ['ConverseStream'],
        );
        expect(replacement).not.toHaveBeenCalled();
      }
    }
  });
  it('rechecks when an awaited stream falls through to completion', async () => {
    const f = fixture(() => f.revoke());
    await expect(f.agent().run({ message: 'read', identity })).rejects.toThrow(/withheld/);
    expect(f.commands.map((c) => c.name)).toEqual(['ConverseStream']);
  });
  it('keeps native component ownership when the Agent runs under Sequence', async () => {
    const f = fixture();
    const sequence = Sequence.create().step('read', f.agent()).build();
    expect(await sequence.run('Read dashboard')).toBe('done');
    expect(f.port.capture).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(f.commands[0].body.messages.at(-1))).toContain('East');
  });
  it('reopens the original private capture after a native consent pause', async () => {
    const f = fixture(undefined, 'done', true);
    const make = () =>
      Agent.create({ provider: f.provider, model, turnResourceCatalog: f.port })
        .tool(
          defineTool({
            name: 'inspect',
            description: 'Inspect',
            inputSchema: { type: 'object' },
            checkIn: 'always',
            execute: () => 'ok',
          }),
        )
        .build();
    const paused = await make().run({ message: 'read', identity });
    if (!isCheckInPause(paused)) throw new Error('missing original pause');
    const cp = JSON.parse(JSON.stringify(paused.checkpoint));
    expect(cp.pausedExecution.runId).toBe(cp.sharedState.turnCatalogCapture.address.runId);
    const crossed = structuredClone(cp);
    crossed.sharedState.turnCatalogCapture.address.runId = 'other';
    await expect(
      make().resume(crossed, checkInApproved({ request: paused.checkIn, by: 'owner' })),
    ).rejects.toThrow(/paused run/);
    expect(f.port.reopen).not.toHaveBeenCalled();
    f.change('West');
    const result = await make().resume(
      cp,
      checkInApproved({ request: paused.checkIn, by: 'owner' }),
    );
    expect(result).toBe('done');
    expect(f.port.capture).toHaveBeenCalledTimes(1);
    expect(f.port.reopen).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(f.commands.at(-1)?.body.messages.at(-1))).toContain('East');
  });
  it('binds consecutive real error checkpoints to the first capture', async () => {
    const f = fixture(undefined, 'done', false, undefined, [
      'tool',
      'error',
      'tool',
      'error',
      'done',
    ]);
    const make = () =>
      Agent.create({ provider: f.provider, model, turnResourceCatalog: f.port })
        .tool(
          defineTool({
            name: 'inspect',
            description: 'Inspect',
            inputSchema: { type: 'object' },
            execute: () => 'ok',
          }),
        )
        .build();
    const failed = async (p: Promise<unknown>) => {
      try {
        await p;
      } catch (e) {
        if (e instanceof RunCheckpointError) return JSON.parse(JSON.stringify(e.checkpoint));
        throw e;
      }
      throw new Error('missing error checkpoint');
    };
    const first = await failed(make().run({ message: 'inspect', identity }));
    const second = await failed(make().resumeOnError(first));
    expect(second.runId).not.toBe(first.runId);
    expect(second.turnCatalogCapture.address.runId).toBe(first.runId);
    f.change('West');
    expect(await make().resumeOnError(second)).toBe('done');
    expect(f.port.capture).toHaveBeenCalledTimes(1);
    expect(f.port.reopen).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(f.commands.at(-1)?.body.messages.at(-1))).toContain('East');
    expect(await make().resumeOnError({ ...second, runId: 'unbound-leg' })).toBe('done');
    expect(JSON.stringify(f.commands.at(-1)?.body.messages.at(-1))).toContain('unavailable');
    expect(f.port.reopen).toHaveBeenCalledTimes(2);
  });
  it.each([
    { covered: false, armed: true },
    { covered: true, armed: true },
    { covered: true, armed: false },
  ])(
    'applies resumed recording coverage $covered with catalog enrollment $armed across two native pauses',
    async ({ covered, armed }) => {
      const f = fixture(undefined, 'done', false, undefined, ['tool', 'tool', 'done']);
      const make = (enrolled = true) =>
        Agent.create({
          provider: f.provider,
          model,
          ...(enrolled && { turnResourceCatalog: f.port }),
        })
          .tool(
            defineTool({
              name: 'inspect',
              description: 'Inspect',
              inputSchema: { type: 'object' },
              checkIn: 'always',
              execute: () => 'ok',
            }),
          )
          .build();
      const first = await make().run({ message: 'inspect', identity });
      if (!isCheckInPause(first)) throw new Error('missing first pause');
      const original = JSON.parse(JSON.stringify(first.checkpoint));
      expect(original.sharedState.turnCatalogCapture.retained).toBe(true);
      const firstCommands = f.commands.length;
      const second = await make(armed).resume(
        original,
        checkInApproved({ request: first.checkIn, by: 'owner' }),
        covered ? { redact: { keys: ['unrelated'] } } : undefined,
      );
      if (!isCheckInPause(second)) throw new Error('missing second pause');
      const cp = JSON.parse(JSON.stringify(second.checkpoint));
      expect(cp.pausedExecution.runId).not.toBe(original.pausedExecution.runId);
      expect(cp.sharedState.turnCatalogCapture.address.runId).toBe(original.pausedExecution.runId);
      expect(cp.sharedState.turnCatalogCapture.retained).toBe(covered ? undefined : true);
      expect(cp.sharedState.turnCatalogAttempts).toHaveLength(armed ? 2 : 0);
      expect(
        cp.sharedState.turnCatalogAttempts.every((a: { frameSha256?: string }) => !a.frameSha256),
      ).toBe(covered);
      expect(f.port.canRead(cp.sharedState.turnCatalogCapture.address, identity)).toBe(true);
      const reads = f.port.reopen.mock.calls.length;
      expect(
        await readTurnResourceCatalog(cp.sharedState.turnCatalogCapture, f.port, identity),
      ).toMatchObject(
        covered ? { status: 'withheld' } : { status: 'complete', rows: [{ ref: 'East' }] },
      );
      expect(f.port.reopen).toHaveBeenCalledTimes(reads + (covered ? 0 : 1));
      f.change('West');
      const final = make(armed);
      expect(
        await final.resume(cp, checkInApproved({ request: second.checkIn, by: 'owner' })),
      ).toBe('done');
      expect(final.checkpoint()?.turnCatalogCapture?.retained).toBe(covered ? undefined : true);
      expect(f.port.capture).toHaveBeenCalledTimes(1);
      expect(f.port.reopen).toHaveBeenCalledTimes(armed ? (covered ? 2 : 3) : 0);
      expect(JSON.stringify(f.commands.slice(firstCommands)).includes('East')).toBe(armed);
      expect(
        await readTurnResourceCatalog(final.checkpoint()!.turnCatalogCapture!, f.port, identity),
      ).toMatchObject(covered ? { status: 'withheld' } : { status: 'complete' });
    },
  );
  it('uses the host snapshot for a typed grouped turn', async () => {
    const f = fixture(undefined, '{"answer":"ok"}');
    const a = Agent.create({
      provider: f.provider,
      model,
      turnResourceCatalog: f.port,
      reactMode: 'dynamic-grouped',
    })
      .outputSchema({ parse: (value: any) => value })
      .build();
    expect(await a.runTyped({ message: 'read', identity })).toEqual({ answer: 'ok' });
    expect(f.port.capture).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(f.commands[0].body.messages.at(-1))).toContain('East');
  });
  it('does not recapture or disclose foreign snapshots on same-turn retries', async () => {
    const f = fixture(),
      a = f.agent();
    await a.run({ message: 'read', identity });
    const saved = a.checkpoint()!;
    for (const capture of [
      undefined,
      {
        ...saved.turnCatalogCapture,
        address: {
          ...saved.turnCatalogCapture!.address!,
          identity: { ...identity, tenant: 'foreign' },
        },
      },
    ]) {
      const cp = {
        ...saved,
        turnCatalogCapture: capture,
        failurePoint: { iteration: 1, phase: 'llm-call' },
      };
      await f.agent().resumeOnError(cp as typeof saved);
      const body = JSON.stringify(f.commands.at(-1)?.body);
      expect(body).toContain('unavailable');
      expect(body).not.toContain('East');
    }
    expect(f.port.capture).toHaveBeenCalledTimes(1);
    expect(f.port.reopen).not.toHaveBeenCalled();
  });
  it('records source failure and withheld permission as distinct gaps', async () => {
    for (const [state, capture] of [
      ['withheld', async () => ({ status: 'withheld' })],
      [
        'unavailable',
        async () => {
          throw new Error('private storage error');
        },
      ],
    ] as const) {
      const f = fixture();
      const a = Agent.create({
        provider: f.provider,
        model,
        turnResourceCatalog: { ...f.port, capture } as TurnResourceCatalog,
      }).build();
      await a.run({ message: 'East', identity });
      expect(a.checkpoint()!.turnCatalogCapture?.status).toBe(state);
      const last = JSON.stringify(f.commands.at(-1)?.body.messages.at(-1));
      expect(last).toContain(state);
      expect(last).not.toContain('East');
    }
  });
  it('refuses a changed native completion before invoking the replacement on fallback', async () => {
    const replacement = vi.fn();
    const f = fixture(() => {
      f.provider.complete = replacement;
    });
    await expect(f.agent().run({ message: 'read', identity })).rejects.toThrow(
      /provider binding changed/,
    );
    expect(f.commands.map((c) => c.name)).toEqual(['ConverseStream']);
    expect(replacement).not.toHaveBeenCalled();
  });
  it('does no catalog work when the option is omitted', async () => {
    const f = fixture();
    await f.agent(false).run('read');
    expect(f.port.capture).not.toHaveBeenCalled();
    expect(JSON.stringify(f.commands)).not.toContain('Resource catalog');
  });
  it('refuses a name-matched wrapper before giving it any bytes', async () => {
    const f = fixture();
    const complete = vi.fn();
    expect(() =>
      Agent.create({
        provider: { name: f.provider.name, complete },
        model,
        turnResourceCatalog: f.port,
      }).build(),
    ).toThrow(/qualified/);
    expect(f.port.capture).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });
});
