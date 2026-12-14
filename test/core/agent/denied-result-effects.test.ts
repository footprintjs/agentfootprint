/** A result rule can veto the proposals of an executed tool without undoing its work. */
import { describe, expect, it } from 'vitest';
import {
  Agent,
  allow,
  ask,
  checkInApproved,
  defineTool,
  deny,
  isPaused,
} from '../../../src/index.js';
import { defineInstruction, defineSkill, skillGraph } from '../../../src/injection-engine.js';
import { bearer } from '../../../src/identity.js';
import { mock } from '../../../src/providers.js';
import type { LLMMessage } from '../../../src/provider-contract/types.js';
import { pausedRequest } from '../../helpers/pausedRequest.js';

const note = defineInstruction({ id: 'note', prompt: 'Next call only.', activeWhen: () => false });
const entry = defineSkill({ id: 'start', description: 'Entry', body: 'Look up.' });
const next = defineSkill({ id: 'next', description: 'Next', body: 'Follow up.' });
const graph = skillGraph().entry(entry).route(entry, next).build();
const effects = [
  { kind: 'require-instruction', instructionId: 'note', deliveryLease: 'next-call' },
  { kind: 'propose-transition', targetSkillId: 'next', reason: 'Follow up.' },
] as const;
const inputSchema = { type: 'object', properties: {} };
const call = { id: 'same', name: 'lookup', args: {} };
const refusal = 'Result withheld.';
const replacement = { content: 'summary', effects: [] };

describe.each(['batch', 'ask', 'check-in', 'credential'] as const)('%s result effects', (door) => {
  it.each([
    'unhooked',
    'allow',
    'rewrite',
    'deny',
    'throw',
    'invalid',
    'rewrite then deny',
    'deny after ceiling',
    'deny after column refusal',
  ])('%s', async (policy) => {
    let entered = 0;
    let ready = false;
    let delivered: string | undefined;
    const columns = policy === 'deny after column refusal';
    const ceiling = policy === 'deny after ceiling';
    const builder = Agent.create({
      model: 'fixture',
      provider: mock({
        respond(request) {
          const message = request.messages.find((m) => m.role === 'tool');
          if (!message) return { toolCalls: [call] };
          delivered = String(message.content);
          return { content: 'Done.' };
        },
      }),
      ...(columns && {
        integrityPosture: 'observe' as const,
        checkColumnTypes: 'enforce' as const,
      }),
      ...(door === 'credential' && {
        credentials: {
          id: 'fixture',
          getCredential: async () =>
            ready
              ? { status: 'issued' as const, credential: bearer('inert-fixture') }
              : {
                  status: 'authorization-required' as const,
                  authorizationUrl: 'https://example.invalid/fixture',
                  sessionId: 'fixture',
                },
        },
      }),
    })
      .injection(note)
      .skillGraph(graph)
      .tool(
        defineTool({
          name: call.name,
          description: 'Fixture lookup',
          inputSchema,
          ...(door === 'check-in' && { checkIn: 'always' as const }),
          ...(door === 'credential' && { needs: { credential: 'fixture' } }),
          ...(ceiling && { resultCeiling: { maxChars: 24 } }),
          ...(columns && { resultColumns: { amount: 'number' as const } }),
          execute: () => {
            entered++;
            const content = ceiling ? 'x'.repeat(100) : columns ? [{ amount: 'text' }] : 'original';
            return { content, effects };
          },
        }),
      );
    if (door === 'ask')
      builder.toolMiddleware({
        name: 'ask',
        onToolCall: () => ask({ question: 'Run?' }),
      });
    if (policy !== 'unhooked')
      builder.toolMiddleware({
        name: 'filter',
        onToolResult: () => {
          if (policy === 'allow') return allow();
          if (policy === 'rewrite') return allow(replacement, 'Summarize.');
          if (policy === 'throw') throw new Error('Synthetic refusal.');
          if (policy === 'invalid') return undefined as never;
          return deny(refusal);
        },
      });
    // The chain visits result hooks in reverse registration order.
    if (policy === 'rewrite then deny')
      builder.toolMiddleware({
        name: 'summary',
        onToolResult: () => allow(replacement, 'Summarize.'),
      });
    const agent = builder.build();
    const events: unknown[] = [];
    const active = new Set<string>();
    agent.on('agentfootprint.tools.effect', ({ payload }) => events.push(payload));
    agent.on('agentfootprint.context.evaluated', ({ payload }) => {
      for (const id of payload.activeIds) active.add(id);
    });
    const run = await agent.run({ message: 'Check.' });
    if (door !== 'batch') {
      if (!isPaused(run)) throw Error('Expected the native pause.');
      expect(entered).toBe(0);
      ready = true;
      const answer =
        door === 'credential'
          ? 'Authorized.'
          : checkInApproved({ request: pausedRequest(run), by: 'fixture' });
      await agent.resume(JSON.parse(JSON.stringify(run.checkpoint)), answer);
    }
    expect(entered).toBe(1);
    const history = agent.getLastSnapshot()?.sharedState.history as readonly LLMMessage[];
    const row = history.find((m) => m.role === 'tool')!;
    expect(row.content).toBe(delivered);
    const permitted = ['allow', 'unhooked', 'rewrite'].includes(policy);
    if (ceiling || columns) {
      expect(row.outcome).toBe('failed');
      expect(row.toolResultDisposition).toBeUndefined();
    } else if (!permitted) expect(row.toolResultDisposition).toBe('withheld');
    if (policy === 'rewrite') {
      expect(row.toolResultDisposition).toBe('rewritten');
      expect(delivered).toBe(JSON.stringify(replacement));
    } else if (permitted) expect(delivered).toBe('original');
    else if (policy !== 'throw' && policy !== 'invalid') expect(delivered).toBe(refusal);
    expect(events).toMatchObject(
      permitted
        ? [
            { outcome: 'accepted', instructionId: 'note' },
            { outcome: 'accepted', targetSkillId: 'next' },
          ]
        : [],
    );
    expect(active.has('note')).toBe(permitted);
    expect(active.has('next')).toBe(permitted);
  });
});

it('keeps the next occurrence with the same provider ID eligible', async () => {
  const agent = Agent.create({
    model: 'fixture',
    provider: mock({
      replies: [{ toolCalls: [call, { ...call, name: 'other' }] }, { content: 'Done.' }],
    }),
  })
    .injection(note)
    .skillGraph(graph)
    .tools(
      [call.name, 'other'].map((name) =>
        defineTool({
          name,
          description: 'Inert lookup',
          inputSchema,
          execute: () => ({ content: 'same value', effects }),
        }),
      ),
    )
    .toolMiddleware({
      name: 'filter',
      onToolResult: ({ toolName }) => (toolName === call.name ? deny(refusal) : allow()),
    })
    .build();
  const owners: string[] = [];
  agent.on('agentfootprint.tools.effect', ({ payload }) => owners.push(payload.toolName));
  await agent.run({ message: 'Check.' });
  expect(owners).toEqual(['other', 'other']);
});
