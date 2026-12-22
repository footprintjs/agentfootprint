import { expect, it } from 'vitest';
import {
  Agent,
  AnswerValidationError,
  checkInApproved,
  coverage,
  defineTool,
  isPaused,
  pauseHere,
  toolFieldVerification,
  type ToolSearch,
} from '../../../src/index.js';
import { defineSkill, skillGraph } from '../../../src/doors/context.js';
import { resumeSearchCatalog } from '../../../src/core/agent/stages/searchCoverage.js';
import { assessAnswer, recordRun } from '../../../src/observe.js';
import { mock } from '../../../src/providers.js';

type Registration = 'tool' | 'skill' | 'graph' | 'shared' | 'provider';
type Change = 'missing' | 'subject' | 'withdrawn' | 'sent' | 'checked' | 'ledger';
interface Case {
  registration: Registration;
  fill?: 'cluster' | 'window';
  change?: Change;
  approve?: boolean;
}

async function resume({ registration, fill, change, approve }: Case, restarted: boolean) {
  const sent = { log: ['A'] };
  const assumed = fill === 'window' ? '2h' : 'cluster-7';
  const asked = fill ? { ...sent, [fill]: assumed } : sent;
  const body = { restarted };
  const lookup = { toolCalls: [{ id: 'lookup', name: 'audit', args: sent }] };
  const ask = { toolCalls: [{ id: 'operator', name: 'ask', args: {} }] };
  const reads: string[] = [];
  const ran: unknown[] = [];

  function make(restoring: boolean) {
    const builder = Agent.create({
      model: 'offline',
      provider: mock({
        thinkingMs: 0,
        chunkDelayMs: 0,
        replies: restoring
          ? [{ content: JSON.stringify(body) }]
          : approve
          ? [lookup]
          : [lookup, ask],
      }),
    });
    if (fill === 'window') builder.time({ zone: 'UTC' });
    const search: ToolSearch = {
      source: { what: 'audit logs', said: ['logs'] },
      subject: {
        what: restoring && change === 'subject' ? 'logins' : 'restarts',
        said: ['events'],
      },
      arguments: [
        { name: 'log', role: 'population' },
        ...(fill
          ? [{ name: fill, role: fill === 'window' ? ('period' as const) : ('filter' as const) }]
          : []),
      ],
      complete: 'within-arguments',
    };
    const audit = defineTool({
      name: 'audit',
      description: 'Check for restarts',
      inputSchema: {
        type: 'object',
        properties: {
          log: { type: 'array', items: { type: 'string' } },
          ...(fill && { [fill]: { type: 'string' } }),
        },
      },
      search,
      ...(fill && { askOrAssume: { [fill]: { assume: assumed } } }),
      ...(fill === 'window' && { period: { argument: 'window', spelling: 'lookback' as const } }),
      ...(approve && { checkIn: 'always' as const }),
      execute: (args) => {
        ran.push(structuredClone(args));
        return coverage(body, { checked: 'declared' });
      },
    });
    builder.tool(
      defineTool({
        name: 'ask',
        description: 'Request confirmation',
        inputSchema: { type: 'object', properties: {} },
        execute: () => pauseHere({ question: 'Proceed?' }),
      }),
    );
    const skill = (id: string) =>
      defineSkill({
        id,
        description: 'Read audit logs',
        body: 'Check for restarts.',
        tools: restoring && change === 'missing' ? [] : [audit],
      });
    if (registration === 'tool') builder.tool(audit);
    else if (registration === 'provider')
      builder.toolProvider({ id: 'external', list: () => [audit] });
    else if (registration === 'graph')
      builder.skillGraph(skillGraph({ skills: [skill('triage')], start: 'triage' }));
    else {
      builder.skill(skill('triage'));
      if (registration === 'shared') builder.skill(skill('review'));
    }
    return builder
      .outputSchema({ parse: (value) => value })
      .answerVerification({
        ...toolFieldVerification({
          task: 'restarts',
          revision: 'r1',
          source: { mode: 'tool', name: 'audit' },
          fields: [{ key: 'restarted', kind: 'boolean', from: 'search', asked }],
          allowed: (id) =>
            !(restoring && change === 'withdrawn') && (!id || id === 'lookup' || id === 'other'),
          read: (occurrence) => {
            reads.push(occurrence);
            return { occurrence, revision: 'r1', values: body };
          },
        }),
        base: {
          id: 'shape',
          version: '1',
          mode: 'enforce',
          validate: () => ({ checks: [{ id: 'object', disposition: 'checked-pass' }] }),
        },
      })
      .build();
  }

  const start = make(false);
  const agent = make(true);
  const recorder = recordRun(agent);
  try {
    const paused = await start.run('Any restarts in A in the last 2h?');
    if (!isPaused(paused)) throw new Error('Expected a pause');
    const checkpoint = JSON.parse(JSON.stringify(paused.checkpoint));
    const state = checkpoint.sharedState;
    if (change === 'sent')
      state.history.find((m: { toolCalls?: unknown }) => m.toolCalls).toolCalls[0].args = asked;
    if (change === 'checked') state.coverageDeclared[0].checked[0].what = 'different service';
    if (change === 'ledger') state.toolCallLedger.calls[0].callId = 'other';
    let delivered = false;
    try {
      const answer = await agent.resume(
        checkpoint,
        approve ? checkInApproved({ request: paused.checkIn!, by: 'operator' }) : 'Approved',
      );
      expect(isPaused(answer)).toBe(false);
      delivered = true;
    } catch (error) {
      if (!(error instanceof AnswerValidationError)) throw error;
    }
    expect(ran).toEqual([asked]);
    const check = agent.answerValidation()?.checks.find((row) => row.path === '/restarted');
    expect(check).toBeDefined();
    const assessment = await agent.assessment();
    const standing = assessment?.standing;
    if (delivered && fill === 'cluster')
      expect(assessment?.reasons.map((row) => row.reason)).toContain('argument-assumed');
    if (delivered)
      expect(assessAnswer(JSON.parse(JSON.stringify(recorder.toRecording()))).standing).toBe(
        standing,
      );
    return { delivered, standing, check, reads };
  } finally {
    recorder.stop();
    await agent.shutdown();
    await start.shutdown();
  }
}

const restored: Case[] = [
  { registration: 'skill' },
  { registration: 'graph' },
  { registration: 'shared' },
  { registration: 'tool', fill: 'cluster' },
  { registration: 'tool', fill: 'window' },
  { registration: 'graph', fill: 'cluster' },
  { registration: 'graph', approve: true },
];
for (const restarted of [true, false]) {
  it.each(restored)(`verifies ${restarted} across a fresh agent (%j)`, async (options) => {
    expect(await resume(options, restarted)).toMatchObject({
      delivered: true,
      check: { disposition: 'checked-pass' },
      reads: ['lookup'],
      standing: options.fill ? 'not-sure' : 'known',
    });
  });
  it(`refuses a provider's prior declaration for ${restarted}`, async () => {
    expect(await resume({ registration: 'provider' }, restarted)).toMatchObject({
      delivered: false,
      reads: [],
      check: { disposition: 'unreachable' },
    });
  });
}
it.each(['missing', 'subject', 'withdrawn', 'sent', 'checked', 'ledger'] as const)(
  'withholds a changed skill search before consulting the reader (%s)',
  async (change) => {
    expect(await resume({ registration: 'graph', fill: 'cluster', change }, true)).toMatchObject({
      delivered: false,
      reads: [],
      check: { disposition: 'unreachable' },
    });
  },
);

it('accepts only one local implementation from the static tool and skill registries', () => {
  const tool = defineTool({
    name: 'audit',
    description: 'Read a log',
    inputSchema: { type: 'object', properties: {} },
    execute: () => {
      throw new Error('Unexpected execution');
    },
  });
  const skill = defineSkill({ id: 'audit', body: 'Review', description: 'Review', tools: [tool] });
  expect(resumeSearchCatalog([], [skill])('audit')).toBeDefined();
  expect(resumeSearchCatalog([], [{ ...skill, flavor: 'fact' }])('audit')).toBeUndefined();
  expect(
    resumeSearchCatalog([{ name: 'audit', tool: { ...tool } }], [skill])('audit'),
  ).toBeUndefined();
  expect(
    resumeSearchCatalog([{ name: 'audit', tool: { ...tool, source: 'remote' } }], [])('audit'),
  ).toBeUndefined();
});
