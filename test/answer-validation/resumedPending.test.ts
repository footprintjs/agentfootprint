/** A result refusal settles delivery. A declared pending job is still in flight. */
import { describe, expect, it } from 'vitest';
import {
  Agent,
  allow,
  AnswerValidationError,
  ask,
  checkInApproved,
  defineTool,
  isPaused,
  type AnswerToolCallsView,
} from '../../src/index.js';
import { mock } from '../../src/providers.js';
import { pausedRequest } from '../helpers/pausedRequest.js';

const call = { name: 'job', id: 'one', args: {} };
const columns = { amount: 'number' } as const;
const rowsets = [{ key: 'rows', columns, source: { kind: 'inline' as const, path: [] } }];

describe.each(['batch', 'ask', 'check-in', 'credential'] as const)('%s job status', (door) => {
  it.each([
    ['rowset', 'pending', false],
    ['ceiling', ' Pending ', false],
    ['columns', 'pending', false],
    ['unchanged', 'pending', false],
    ['rowset', 'partial', true],
    ['ceiling', 'success', true],
    ['columns', 'invalid', true],
    ['rowset', 'denied', true],
    ['rowset', 'failure', true],
    ['rowset', 'absent', true],
    ['ceiling', 'plain data', true],
  ] as const)('%s with %s', async (limit, status, complete) => {
    const seen: AnswerToolCallsView[] = [];
    const ends: unknown[] = [];
    let delivered: unknown;
    let granted = false;
    let entered = 0;
    const builder = Agent.create({
      model: 'mock',
      integrityPosture: limit === 'columns' ? 'observe' : 'dev',
      checkColumnTypes: 'enforce',
      answerLayer: true,
      ...(door === 'credential' && {
        credentials: {
          id: 'fixture',
          getCredential: async () =>
            granted
              ? {
                  status: 'issued' as const,
                  credential: { kind: 'fixture', toHeaders: () => ({}) },
                }
              : {
                  status: 'authorization-required' as const,
                  sessionId: 'fixture',
                  authorizationUrl: 'https://example.invalid/fixture',
                },
        },
      }),
      provider: mock({ replies: [{ toolCalls: [call] }, JSON.stringify({ text: 'Done.' })] }),
    })
      .outputSchema({ parse: (value) => value })
      .answerValidation({
        id: 'listed',
        version: '1',
        validate(_reply, context) {
          seen.push(context.toolCalls);
          return { checks: [{ id: 'listed', disposition: 'checked-pass' }] };
        },
      })
      .tool(
        defineTool({
          name: call.name,
          description: 'Start a job.',
          ...(door === 'check-in' && { checkIn: 'always' as const }),
          ...(door === 'credential' && { needs: { credential: 'fixture' } }),
          ...(limit === 'ceiling' && { resultCeiling: { maxChars: 5 } }),
          ...(limit === 'columns' && { resultColumns: columns }),
          ...(limit === 'rowset' && { resultRowsets: rowsets }),
          execute() {
            entered++;
            const content = [{ amount: 'wrong type' }];
            // A status-shaped data field has no declaration authority.
            return status === 'plain data'
              ? { content, status: 'pending' }
              : { content, status, effects: [] };
          },
        }),
      );
    if (door === 'ask')
      builder.toolMiddleware({ name: 'approval', onToolCall: () => ask({ question: 'Run?' }) });
    const agent = builder.build();
    agent.on('agentfootprint.stream.tool_end', ({ payload }) => ends.push(payload));
    agent.on('agentfootprint.agent.iteration_end', ({ payload }) => {
      delivered ??= payload.history?.find((message) => message.role === 'tool');
    });
    async function run() {
      const initial = await agent.run({ message: 'Start.' });
      if (door === 'batch') return initial;
      if (!isPaused(initial)) throw Error('Expected a pause.');
      expect(entered).toBe(0);
      granted = true;
      return agent.resume(
        JSON.parse(JSON.stringify(initial.checkpoint)),
        door === 'credential'
          ? 'Authorized.'
          : checkInApproved({ request: pausedRequest(initial), by: 'fixture' }),
      );
    }
    if (complete) await run();
    else await expect(run()).rejects.toBeInstanceOf(AnswerValidationError);
    const refused = limit !== 'unchanged';
    expect(entered).toBe(1);
    expect(ends).toMatchObject([{ entered: true, status: refused ? 'invalid' : 'pending' }]);
    expect(delivered).toMatchObject(
      refused
        ? { reportedStatus: 'invalid', outcome: 'failed', toolResultExecution: 'returned-unserved' }
        : { reportedStatus: 'pending', toolResultExecution: 'returned' },
    );
    expect(seen).toEqual([
      {
        calls: [{ name: call.name, callId: call.id, outcome: refused ? 'error' : 'ok' }],
        complete,
      },
    ]);
    expect(agent.answerValidation()).toMatchObject(
      complete ? { status: 'passed' } : { status: 'unverified', reason: 'tool-calls-incomplete' },
    );
  });
});

it('keeps refusal evidence when a rule rewrites a pending job’s size refusal', async () => {
  const agent = Agent.create({
    model: 'mock',
    provider: mock({
      replies: [{ toolCalls: [{ ...call, args: { item: 'ITEM-A' } }] }, 'Done.'],
    }),
  })
    .tool(
      defineTool({
        name: call.name,
        description: 'Start a job.',
        inputSchema: { type: 'object', properties: { item: { type: 'string' } } },
        resultCeiling: { maxChars: 3 },
        execute: () => ({ content: 'Example', effects: [], status: 'pending' }),
      }),
    )
    .toolMiddleware({
      name: 'approval',
      onToolCall: () => ask({ question: 'Run?' }),
      onToolResult: () => allow('ITEM-A does not exist.', 'Summary.'),
    })
    .negativeClaims({ prose: true })
    .build();
  const initial = await agent.run({ message: 'Start.' });
  if (!isPaused(initial)) throw Error('Expected a pause.');
  await agent.resume(
    JSON.parse(JSON.stringify(initial.checkpoint)),
    checkInApproved({ request: pausedRequest(initial), by: 'fixture' }),
  );
  expect(agent.checkpoint()?.negativeClaimState?.overclaims).toMatchObject([
    { tool: call.name, code: 'refusal-asserts-absence' },
  ]);
});
