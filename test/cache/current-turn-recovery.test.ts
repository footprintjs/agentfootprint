import { describe, expect, it } from 'vitest';
import {
  Agent,
  canResume,
  defineTool,
  isPaused,
  pauseHere,
  resumeToolResult,
  RunCheckpointError,
} from '../../src/index.js';
import { invokeModelGateway } from '../../src/doors/providers.js';

const model = 'us.anthropic.claude-sonnet-4-6';
const privateText = 'transient-viewer-data';
const stored = (value: unknown) => JSON.parse(JSON.stringify(value));

function fixture(...script: ('error' | 'lookup' | 'answer')[]) {
  const bodies: string[] = [];
  let reads = 0;
  const gateway = invokeModelGateway({
    baseUrl: 'https://example.invalid',
    apiKeyHeader: 'x-api-key',
    apiKey: 'fixture',
    model,
    fetch: async (_url, init) => {
      bodies.push(String(init?.body));
      const step = script.shift();
      if (step === 'error') return new Response('busy', { status: 503 });
      const tool = step === 'lookup';
      return Response.json({
        type: 'message',
        role: 'assistant',
        model,
        id: 'm' + bodies.length,
        content: tool
          ? [{ type: 'tool_use', name: 'lookup', id: 'c1', input: {} }]
          : [{ type: 'text', text: 'ok' }],
        stop_reason: tool ? 'tool_use' : 'end_turn',
        usage: { input_tokens: 5, output_tokens: 1 },
      });
    },
  });
  const provider = { ...gateway, stream: undefined };
  const make = (revision?: string, pause = false) => {
    const builder = Agent.create({ provider, model }).tool(
      defineTool({
        name: 'lookup',
        description: 'Read the selected page.',
        inputSchema: { type: 'object', properties: {} },
        execute: () => (pause ? pauseHere({ page: 'current' }) : 'measured'),
      }),
    );
    if (revision === undefined) return builder.build();
    return builder
      .configure(() => ({
        currentTurnData: () => {
          reads++;
          return { source: 'viewer', revision, text: privateText };
        },
      }))
      .build();
  };
  return { make, bodies, reads: () => reads };
}

describe('current-turn data recovery', () => {
  it('refuses replay from checkpoint() even if the first send failed', async () => {
    const { make, bodies } = fixture('error');
    const agent = make('v1');
    await expect(agent.run('start')).rejects.toThrow();
    const cp = stored(agent.checkpoint());
    expect(cp.currentTurnDataRequired).toBe(true);
    expect(JSON.stringify(cp)).not.toContain(privateText);
    await expect(make().resumeOnError(cp)).rejects.toThrow(/current turn data expired/i);
    await expect(make().resumeOnError({ ...cp, currentTurnDataRequired: false })).rejects.toThrow(
      /marker/,
    );
    expect(bodies).toHaveLength(1);
  });

  it('keeps the same restriction on the crash checkpoint after a completed tool', async () => {
    const { make, bodies, reads } = fixture('lookup', 'error');
    const error: unknown = await make('v1')
      .run('start')
      .catch((cause: unknown) => cause);
    if (!(error instanceof RunCheckpointError)) throw Error('Expected the post-tool checkpoint');
    expect(canResume(error)).toBe(false);
    expect(error.message).toMatch(/current turn data expired/i);
    const cp = stored(error.checkpoint);
    expect(cp.currentTurnDataRequired).toBe(true);
    expect(JSON.stringify(cp)).not.toContain(privateText);
    const before = reads();
    for (const revision of [undefined, 'v1', 'v2']) {
      await expect(make(revision).resumeOnError(cp)).rejects.toThrow(/current turn data expired/i);
    }
    expect(reads()).toBe(before);
    expect(bodies).toHaveLength(2);
  });

  it('allows a new turn with fresh data and an ordinary turn without the old reader', async () => {
    const { make, bodies } = fixture('answer', 'answer', 'answer');
    const first = make('v1');
    await first.run('start');
    const cp = stored(first.checkpoint());
    await make('v2').run({ message: 'next', continueFrom: cp });
    expect(bodies[1]).toContain('v2');
    expect(bodies[1]).not.toContain('v1');
    const ordinary = make();
    await ordinary.run({ message: 'other', continueFrom: cp });
    expect(ordinary.checkpoint()).not.toHaveProperty('currentTurnDataRequired');
    expect(bodies[2]).not.toContain(privateText);
  });

  it('preserves an ordinary crash replay', async () => {
    const { make, bodies } = fixture('lookup', 'error', 'answer');
    const error: unknown = await make()
      .run('start')
      .catch((cause: unknown) => cause);
    if (!(error instanceof RunCheckpointError)) throw Error('Expected an ordinary checkpoint');
    expect(error.checkpoint).not.toHaveProperty('currentTurnDataRequired');
    await expect(make().resumeOnError(stored(error.checkpoint))).resolves.toBe('ok');
    expect(bodies).toHaveLength(3);
  });

  it("cannot reuse the previous leg's reader after a native pause", async () => {
    const { make, bodies } = fixture('lookup');
    const agent = make('v1', true);
    const first = await agent.run('start');
    if (!isPaused(first)) throw Error('Expected a pause');
    expect(JSON.stringify(first.checkpoint)).not.toContain(privateText);
    await expect(
      agent.resume(
        stored(first.checkpoint),
        resumeToolResult({ status: 'partial', content: 'One page.' }),
      ),
    ).rejects.toThrow(/current turn data/i);
    expect(bodies).toHaveLength(1);
  });
});
