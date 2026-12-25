/**
 * Security — an answer that is not accepted never closes the question.
 *
 * A tolerant `Parallel` (`mergeOutcomesWithFn`) goes on without a branch that failed. Since FootPrintJS 17 it
 * does so after a resume, too. An answer that was refused must not count as such a failure: the run would go
 * on past a question that nobody answered. So `resume()` rejects, no other branch is asked, no merge runs,
 * and the right answer to the SAME checkpoint then works. That holds for every way this library asks, and for
 * every error before the answer is taken. An error after that is the step's own.
 *
 * Every case but the last reads the same on all supported engines.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Agent,
  ask,
  checkInApproved,
  defineTool,
  isAskPause,
  isCheckInPause,
  isInputPause,
  isPaused,
  Parallel,
  pauseHere,
  type RunnerPauseOutcome,
  type ToolMiddleware,
} from '../../../src/index.js';
import type { LLMProvider, LLMResponse } from '../../../src/provider-contract/types.js';
import { refuseAnswer } from '../../../src/lib/refuseAnswer.js';
import type { AnswerConsumption } from '../../../src/core/answerConsumption.js';
import { throwFromAnsweredStep } from '../../../src/core/agent/stages/toolCalls/resume/openQuestion.js';

type Call = { id: string; name: string; args: Record<string, unknown> };
type Checkpoint = RunnerPauseOutcome['checkpoint'];

const reply = (content: string, toolCalls: readonly Call[] = []): LLMResponse => ({
  content,
  toolCalls,
  usage: { input: 1, output: 1 },
  stopReason: toolCalls.length > 0 ? 'tool_use' : 'stop',
});

/** One call of `name`, then `done`. */
function callsOnce(name: string, args: Record<string, unknown> = {}): LLMProvider {
  return {
    name: 'mock',
    complete: async ({ messages }) =>
      messages.some((m) => m.role === 'tool')
        ? reply('done')
        : reply('', [{ id: 't1', name, args }]),
  };
}

const says = (content: string): LLMProvider => ({
  name: 'mock',
  complete: async () => reply(content),
});
const agentOf = (provider: LLMProvider) =>
  Agent.create({ provider, model: 'mock', reactMode: 'dynamic' }).system('bot');

const refund = (exec: () => string, checkIn = true) =>
  defineTool({
    name: 'refund',
    description: 'Refund the customer',
    inputSchema: { type: 'object', properties: {} },
    ...(checkIn && { checkIn: 'always' as const }),
    execute: exec,
  });

/** What a store gives back: plain JSON, and a new object for every attempt. */
const stored = (paused: RunnerPauseOutcome): Checkpoint =>
  JSON.parse(JSON.stringify(paused.checkpoint)) as Checkpoint;

function paused<T extends RunnerPauseOutcome>(out: unknown, is: (o: unknown) => boolean): T {
  expect(is(out)).toBe(true);
  return out as T;
}

type CheckInPause = RunnerPauseOutcome & { checkIn: NonNullable<RunnerPauseOutcome['checkIn']> };
const checkInOf = (out: unknown) => paused<CheckInPause>(out, isCheckInPause);

/** A tolerant `Parallel`: `asks` beside a branch that is done. Its merge tells which branch failed. */
function besideDone(asks: ReturnType<ReturnType<typeof agentOf>['build']>) {
  const merged = vi.fn((outcomes: Record<string, { ok: boolean }>) =>
    Object.entries(outcomes)
      .map(([id, { ok }]) => `${id}:${ok ? 'ok' : 'failed'}`)
      .sort()
      .join(' '),
  );
  const run = Parallel.create()
    .branch('asks', asks)
    .branch('free', agentOf(says('free')).build())
    .mergeOutcomesWithFn(merged)
    .build();
  return { run, merged };
}

afterEach(() => vi.restoreAllMocks());

describe('a refused answer inside a tolerant Parallel', () => {
  it('leaves the last open question open: resume() rejects, no merge runs, the right answer works', async () => {
    const exec = vi.fn(() => 'refunded');
    const { run, merged } = besideDone(agentOf(callsOnce('refund')).tool(refund(exec)).build());
    const other = checkInOf(
      await agentOf(callsOnce('refund')).tool(refund(exec)).build().run({ message: 'go' }),
    );
    const asked = checkInOf(await run.run({ message: 'go' }));

    const wrong = checkInApproved({ request: other.checkIn, by: 'maya' });
    await expect(run.resume(stored(asked), wrong)).rejects.toMatchObject({
      code: 'ERR_RESUME_DECISION',
      reason: 'other-request',
    });
    await expect(run.resume(stored(asked), 'approved')).rejects.toMatchObject({
      code: 'ERR_DECISION_REQUIRED',
    });
    expect(merged).not.toHaveBeenCalled();
    expect(exec).not.toHaveBeenCalled();

    const right = checkInApproved({ request: asked.checkIn, by: 'maya' });
    expect(await run.resume(stored(asked), right)).toBe('asks:ok free:ok');
    expect(exec).toHaveBeenCalledTimes(1);

    // The same answer again is a replay. It must not finish the run a second time without its tool.
    await expect(run.resume(stored(asked), right)).rejects.toMatchObject({
      reason: 'already-answered',
    });
    expect(merged).toHaveBeenCalledTimes(1);
    expect(exec).toHaveBeenCalledTimes(1);
  });

  it('does not ask the next branch in place of the one whose answer was refused', async () => {
    const one = vi.fn(() => 'one');
    const two = vi.fn(() => 'two');
    const run = Parallel.create()
      .branch('one', agentOf(callsOnce('refund')).tool(refund(one)).build())
      .branch('two', agentOf(callsOnce('refund')).tool(refund(two)).build())
      .mergeOutcomesWithFn((outcomes) => JSON.stringify(outcomes))
      .build();
    const first = checkInOf(await run.run({ message: 'go' }));
    const wrong = checkInApproved({ request: { ...first.checkIn, id: 'another' }, by: 'maya' });
    await expect(run.resume(stored(first), wrong)).rejects.toMatchObject({
      reason: 'other-request',
    });

    const second = checkInOf(
      await run.resume(stored(first), checkInApproved({ request: first.checkIn, by: 'maya' })),
    );
    expect(second.checkIn.id).not.toBe(first.checkIn.id);
    const out = await run.resume(
      stored(second),
      checkInApproved({ request: second.checkIn, by: 'maya' }),
    );
    expect(JSON.parse(out as string)).toEqual({
      one: { ok: true, value: 'done' },
      two: { ok: true, value: 'done' },
    });
    expect(one.mock.calls.length + two.mock.calls.length).toBe(2);
  });

  it('keeps a question that a tool rule asked', async () => {
    const exec = vi.fn(() => 'refunded');
    const asksFirst: ToolMiddleware = {
      name: 'approval',
      onToolCall: () => ask({ question: 'Refund?' }),
    };
    const { run, merged } = besideDone(
      agentOf(callsOnce('refund')).tool(refund(exec, false)).toolMiddleware(asksFirst).build(),
    );
    const asked = paused<RunnerPauseOutcome & { ask: NonNullable<RunnerPauseOutcome['ask']> }>(
      await run.run({ message: 'go' }),
      isAskPause,
    );
    await expect(
      run.resume(stored(asked), checkInApproved({ request: { ...asked.ask, id: 'x' }, by: 'm' })),
    ).rejects.toMatchObject({ reason: 'other-request' });
    expect(merged).not.toHaveBeenCalled();
    expect(
      await run.resume(stored(asked), checkInApproved({ request: asked.ask, by: 'maya' })),
    ).toBe('asks:ok free:ok');
    expect(exec).toHaveBeenCalledTimes(1);
  });

  it('keeps a question that a tool asked, when the answer is nothing', async () => {
    const { run, merged } = besideDone(
      agentOf(callsOnce('ask_person'))
        .tool(
          defineTool({
            name: 'ask_person',
            description: 'Ask the person',
            inputSchema: { type: 'object', properties: {} },
            execute: () => pauseHere({ question: 'Which one?' }),
          }),
        )
        .build(),
    );
    const asked = paused<RunnerPauseOutcome>(await run.run({ message: 'go' }), isPaused);
    await expect(run.resume(stored(asked), undefined)).rejects.toMatchObject({
      code: 'ERR_PAUSE_ANSWER_REQUIRED',
    });
    expect(merged).not.toHaveBeenCalled();
    expect(await run.resume(stored(asked), 'the first')).toBe('asks:ok free:ok');
  });

  it('keeps a question for a value the model left out', async () => {
    const exec = vi.fn(() => '3 rows');
    const search = defineTool({
      name: 'search_logs',
      description: 'Search the logs',
      inputSchema: {
        type: 'object',
        required: ['window'],
        properties: { window: { type: 'string', enum: ['1h', '24h'] } },
      },
      askOrAssume: { window: { ask: 'Which period?', choices: ['1h', '24h'] } },
      execute: exec,
    });
    const { run, merged } = besideDone(agentOf(callsOnce('search_logs')).tool(search).build());
    const asked = paused<
      RunnerPauseOutcome & {
        awaitingInput: { requestId: string; fields: readonly { id: string }[] };
      }
    >(await run.run({ message: 'go' }), isInputPause);
    const values = { [asked.awaitingInput.fields[0]!.id]: '24h' };
    await expect(run.resume(stored(asked), { requestId: 'another', values })).rejects.toMatchObject(
      { code: 'ERR_INPUT_REQUEST_INVALID' },
    );
    expect(merged).not.toHaveBeenCalled();
    expect(exec).not.toHaveBeenCalled();
    expect(
      await run.resume(stored(asked), { requestId: asked.awaitingInput.requestId, values }),
    ).toBe('asks:ok free:ok');
    expect(exec).toHaveBeenCalledTimes(1);
  });
});

describe('an error before the answer is taken', () => {
  it('leaves the question open when the store of used decisions fails', async () => {
    const exec = vi.fn(() => 'refunded');
    let down = true;
    const used = new Set<string>();
    const asks = Agent.create({
      provider: callsOnce('refund'),
      model: 'mock',
      decisionLedger: {
        spend: (id) => {
          if (down) throw new Error('store is down');
          return !used.has(id) && used.add(id) !== undefined;
        },
      },
    })
      .system('bot')
      .tool(refund(exec))
      .build();
    const { run, merged } = besideDone(asks);
    const asked = checkInOf(await run.run({ message: 'go' }));
    const right = checkInApproved({ request: asked.checkIn, by: 'maya' });
    await expect(run.resume(stored(asked), right)).rejects.toThrow('store is down');
    expect(merged).not.toHaveBeenCalled();
    down = false;
    expect(await run.resume(stored(asked), right)).toBe('asks:ok free:ok');
    expect(exec).toHaveBeenCalledTimes(1);
  });
});

describe('an error before the answer is taken, from the tool catalog', () => {
  it('leaves the question open', async () => {
    const exec = vi.fn(() => 'refunded');
    let down = false;
    const { run, merged } = besideDone(
      agentOf(callsOnce('refund'))
        .toolProvider({
          id: 'catalog',
          list: async () => {
            if (down) throw new Error('catalog is down');
            return [refund(exec)];
          },
        })
        .build(),
    );
    const asked = checkInOf(await run.run({ message: 'go' }));
    const right = checkInApproved({ request: asked.checkIn, by: 'maya' });
    down = true;
    await expect(run.resume(stored(asked), right)).rejects.toThrow('catalog is down');
    expect(merged).not.toHaveBeenCalled();
    expect(exec).not.toHaveBeenCalled();
    down = false;
    expect(await run.resume(stored(asked), right)).toBe('asks:ok free:ok');
    expect(exec).toHaveBeenCalledTimes(1);
  });
});

describe.runIf(refuseAnswer !== undefined)('which errors refuse the answer', () => {
  // The engine's refusal names a scope that is not one, so it shows whether it was called.
  const thrownBy = (consumed: boolean, error: unknown): unknown => {
    try {
      return throwFromAnsweredStep({}, { consumed } as AnswerConsumption, error);
    } catch (thrown) {
      return thrown;
    }
  };
  const named = (name: string) => Object.assign(new Error('next question'), { name });

  it('none after it is taken, and never the next question', () => {
    const failure = new Error('failed');
    expect(thrownBy(true, failure)).toBe(failure);
    for (const name of ['PauseSignal', 'InterruptSignal']) {
      const question = named(name);
      expect(thrownBy(false, question)).toBe(question);
    }
  });

  it('every other one, also a value that only carries the name of a question', () => {
    const trapped = new Proxy({}, { get: () => expect.unreachable('read') });
    for (const error of [new Error('failed'), { name: 'PauseSignal' }, null, trapped]) {
      expect(String((thrownBy(false, error) as Error).message)).toContain('refuseAnswer(scope');
    }
  });
});

describe('an error after the answer is taken', () => {
  // Before 17 every error after an answer rejects `resume()`.
  it.runIf(refuseAnswer !== undefined)(
    'is a failed branch, as in a run without a question',
    async () => {
      const exec = vi.fn(() => 'refunded');
      let calls = 0;
      const { run, merged } = besideDone(
        agentOf({
          name: 'mock',
          complete: async () => {
            calls += 1;
            if (calls > 1) throw new Error('model is down');
            return reply('', [{ id: 't1', name: 'refund', args: {} }]);
          },
        })
          .tool(refund(exec))
          .build(),
      );
      const asked = checkInOf(await run.run({ message: 'go' }));
      const out = await run.resume(
        stored(asked),
        checkInApproved({ request: asked.checkIn, by: 'maya' }),
      );
      expect(out).toBe('asks:failed free:ok');
      expect(merged).toHaveBeenCalledTimes(1);
      expect(exec).toHaveBeenCalledTimes(1);
    },
  );
});
