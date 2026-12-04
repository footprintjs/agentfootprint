import { setImmediate } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';

import {
  Agent,
  askHuman,
  checkInApproved,
  defineTool,
  isPaused,
  reportScriptOutcome,
  type ToolExecutionContext,
} from '../../../../src/index.js';
import { mock } from '../../../../src/providers.js';
import { pausedRequest } from '../../../helpers/pausedRequest.js';
import { checkerOf, target } from '../fixtures/innerCalls.js';

function latch() {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { release, wait };
}

describe.each(['initial', 'approved'] as const)('script report on %s execution', (route) => {
  it('closes to late reports while an inner permission decision still blocks settlement', async () => {
    const inner = target('look_up');
    const checking = latch();
    const releaseCheck = latch();
    let retained: ToolExecutionContext | undefined;
    let decision: Promise<string> | undefined;
    const script = defineTool<{ code: string }, string>({
      name: 'submit',
      description: 'Submit a program.',
      inputSchema: { type: 'object', properties: { code: { type: 'string' } } },
      script: { argument: 'code' },
      ...(route === 'approved' && { checkIn: 'always' as const }),
      async execute(_args, ctx) {
        retained = ctx;
        decision = ctx.tools!.call('look_up', {}).then(
          () => 'entered',
          (error: Error) => error.message,
        );
        await checking.wait;
        return route === 'initial' ? askHuman({ question: 'Continue?' }) : 'done';
      },
    });
    const agent = Agent.create({
      provider: mock({
        replies: [
          { toolCalls: [{ id: 'call', name: 'submit', args: { code: '42' } }] },
          { content: 'Done.' },
        ],
      }),
      model: 'mock',
      permissionChecker: checkerOf(async (req) => {
        if (req.target === 'look_up') {
          checking.release();
          await releaseCheck.wait;
        }
        return { result: 'allow' };
      }),
    })
      .tools([script, inner.tool])
      .scriptTravelsWithTheAnswer()
      .build();

    let running = agent.run('Compute.');
    if (route === 'approved') {
      const paused = await running;
      if (!isPaused(paused)) throw new Error('Expected a check-in');
      running = agent.resume(
        paused.checkpoint,
        checkInApproved({ request: pausedRequest(paused), by: 'user' }),
      );
    }
    let settled = false;
    const observed = running.then((value) => {
      settled = true;
      return value;
    });
    await checking.wait;
    // The script's return or ask has reached its finally. Only the held
    // admission can make further progress before settlement.
    await setImmediate();
    try {
      expect(settled).toBe(false);
      expect(reportScriptOutcome(retained!, { status: 'failed' })).toBe(false);
    } finally {
      releaseCheck.release();
    }
    const result = await observed;
    expect(await decision).toMatch(/has ended/);
    expect(inner.entered).toEqual([]);
    if (route === 'initial' && !isPaused(result)) throw new Error('Expected an input pause');
    const answer = isPaused(result) ? await agent.resume(result.checkpoint, 'yes') : result;
    expect(answer).toContain('Done.');
    expect(answer).not.toContain('Host runner reported');
  });
});
