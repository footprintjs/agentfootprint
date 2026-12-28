/**
 * Security — an answered pause is used once, also when the findings check refuses its call.
 *
 *   paused without findings ──▶ findings switched on ──▶ answered ──▶ the stored call's findings data is refused
 *
 * The refused call does not run, and the flow around the agent goes on to its next step, which can be a payment. So the
 * answer is used up there, too: the same saved pause, resumed again, would run that next step a second time.
 */
import { describe, expect, it } from 'vitest';
import {
  Agent,
  ask,
  checkInApproved,
  defineTool,
  inMemoryDecisionLedger,
  isPaused,
  Parallel,
  Sequence,
  type RunnerPauseOutcome,
} from '../../../src/index.js';
import type { LLMProvider } from '../../../src/provider-contract/types.js';
import { pausedRequest } from '../../helpers/pausedRequest.js';

/** Findings data no findings check accepts: a standing for a result that was never served, and a basis of 5. */
const DAMAGED = { _findings: { previous: [{ toolCallId: 'never-was', standing: 'x' }], basis: 5 } };

const calls = (name: string, args: object = {}): LLMProvider => ({
  name: 'scripted',
  complete: async ({ messages }) => {
    const answered = messages.some((message) => message.role === 'tool');
    return {
      content: answered ? 'Over.' : '',
      toolCalls: answered ? [] : [{ id: `${name}-1`, name, args }],
      usage: { input: 1, output: 1 },
      stopReason: answered ? 'stop' : 'tool_use',
    };
  },
});

type Gate = 'check-in' | 'ask' | 'sign-in';

/** A flow of two agents: the first looks something up behind `gate`, and the second pays. */
function world(gate: Gate, args: object) {
  const ran = { lookup: 0, pay: 0 };
  let signedIn = false;
  const ledger = inMemoryDecisionLedger();
  const tool = (name: 'lookup' | 'pay', more: object = {}) =>
    defineTool({
      name,
      description: name,
      inputSchema: { type: 'object', properties: {} },
      execute: () => {
        ran[name] += 1;
        return 'done';
      },
      ...more,
    } as never);
  const looksUp = (findings: boolean) => {
    const builder = Agent.create({
      provider: calls('lookup', args),
      model: 'm',
      decisionLedger: ledger,
      credentials: {
        name: 'vault',
        getCredential: async () =>
          signedIn
            ? { status: 'issued', credential: { kind: 'bearer', token: 'T' } }
            : {
                status: 'authorization-required',
                authorizationUrl: 'https://bank.example/authorize?state=1',
                sessionId: 's1',
              },
      },
    } as never).tool(
      tool('lookup', {
        ...(gate === 'check-in' && { checkIn: 'always' }),
        ...(gate === 'sign-in' && { needs: { credential: 'bank' } }),
      }),
    );
    if (gate === 'ask')
      builder.toolMiddleware({ name: 'asks', onToolCall: () => ask({ question: 'Look it up?' }) });
    return (findings ? builder.findings() : builder).build();
  };
  const flow = (findings: boolean) =>
    Sequence.create()
      .step(
        'first',
        Parallel.create({ id: 'P' })
          .branch('lookup', looksUp(findings))
          .branch('other', Agent.create({ provider: calls('none'), model: 'm' }).build())
          .mergeOutcomesWithFn(() => 'merged')
          .build(),
      )
      .step(
        'pay',
        Agent.create({ provider: calls('pay'), model: 'm' })
          .tool(tool('pay'))
          .build(),
      )
      .build();
  return { ran, flow, looksUp, signIn: () => (signedIn = true) };
}

type Checkpoint = RunnerPauseOutcome['checkpoint'];
interface Resumable {
  run(input: { message: string }): Promise<unknown>;
  resume(checkpoint: Checkpoint, input?: unknown): Promise<unknown>;
}

/** Pause without findings, then resume the same saved pause `times` times with findings switched on. */
async function answered(
  runner: (findings: boolean) => Resumable,
  gate: Gate,
  signIn: () => void,
  times: number,
) {
  const paused = await runner(false).run({ message: 'go' });
  if (!isPaused(paused)) throw new Error('expected a pause');
  const answer =
    gate === 'sign-in'
      ? undefined
      : checkInApproved({ request: pausedRequest(paused), by: 'manager' });
  signIn();
  const later = runner(true);
  const ends: unknown[] = [];
  for (let i = 0; i < times; i += 1)
    ends.push(
      await later.resume(JSON.parse(JSON.stringify(paused.checkpoint)), answer).then(
        () => 'went on',
        (error: { reason?: string }) => error.reason,
      ),
    );
  return ends;
}

describe.each(['check-in', 'ask', 'sign-in'] as const)('%s in a flow', (gate) => {
  it('a refused call uses the answer up, so the next step runs once', async () => {
    const { ran, flow, signIn } = world(gate, DAMAGED);
    const ends = await answered(flow, gate, signIn, 3);
    expect(ran).toEqual({ lookup: 0, pay: 1 });
    expect(ends).toEqual(['went on', 'already-answered', 'already-answered']);
  });

  it('a sound call runs once with findings switched on', async () => {
    const { ran, flow, signIn } = world(gate, {});
    const ends = await answered(flow, gate, signIn, 2);
    expect(ran).toEqual({ lookup: 1, pay: 1 });
    expect(ends).toEqual(['went on', 'already-answered']);
  });
});

describe('an agent that runs by itself', () => {
  it.each(['check-in', 'ask'] as const)('%s: a refused call uses the approval up', async (gate) => {
    const { ran, looksUp, signIn } = world(gate, DAMAGED);
    const ends = await answered(looksUp, gate, signIn, 2);
    expect(ran.lookup).toBe(0);
    // Its turn ends with the refusal, and no later resume brings the call back.
    expect(ends).toEqual([expect.stringContaining('findings-reference'), 'already-answered']);
  });
});
