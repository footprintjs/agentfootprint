import type { ExecutorResult, FlowchartCheckpoint } from 'footprintjs';
import { describe, expect, it } from 'vitest';

import {
  followResume,
  isAskedAgain,
  isSamePause,
  leavesSignInOpen,
  leaveSignInOpen,
  signInQuestion,
} from './signInStillOpen.js';

const LINK = 'https://bank.example/authorize?state=SECRET';
const question = signInQuestion(
  { toolCallId: 'c1', toolName: 'pay' },
  { service: 'bank', authorizationUrl: LINK, sessionId: 's2' },
);
const asked = (runId: string, runtimeStageId = 'ToolCalls#4') =>
  ({
    sharedState: { note: ['kept'] },
    pausedStageId: 'ToolCalls',
    pausedAt: 1,
    pausedExecution: { runId, runtimeStageId },
    pauseData: { toolCallId: 'c1', reason: 'kept', authorization: { authorizationUrl: 'old' } },
  } as unknown as FlowchartCheckpoint);

describe('followResume', () => {
  it('turns the error of its own run into the question again, and leaves the given checkpoint alone', async () => {
    const checkpoint = asked('r1');
    const before = structuredClone(checkpoint);
    const resumed = followResume(checkpoint);
    resumed.begin('r2');
    const error = leaveSignInOpen('r2', question, undefined);
    expect(leavesSignInOpen('r2')).toBe(true);
    const result = (await resumed.result(Promise.reject(error))) as { checkpoint: object };
    expect(isAskedAgain(result)).toBe(true);
    expect(result).toEqual({
      paused: true,
      checkpoint: { ...before, pauseData: { ...(before.pauseData as object), ...question } },
    });
    expect(checkpoint).toEqual(before);
    expect(resumed.cameTooEarly(error)).toBe(true);
    // The note goes with the leg.
    expect(leavesSignInOpen('r2')).toBe(false);
  });

  it('is a failed run when the caller left in that very moment, and says so every time', async () => {
    const caller = new AbortController();
    const resumed = followResume(asked('r1'));
    resumed.begin('r6');
    const error = leaveSignInOpen('r6', question, caller.signal);
    caller.abort();
    expect(leavesSignInOpen('r6')).toBe(false);
    await expect(resumed.result(Promise.reject(error))).rejects.toBe(error);

    // Decided already: the caller who leaves later changes nothing.
    const late = new AbortController();
    const second = followResume(asked('r1'));
    second.begin('r7');
    const open = leaveSignInOpen('r7', question, late.signal);
    expect(leavesSignInOpen('r7')).toBe(true);
    late.abort();
    expect(isAskedAgain(await second.result(Promise.reject(open)))).toBe(true);
  });

  it('passes every result and every other error through, and keeps no note', async () => {
    const done = { ok: true } as unknown as ExecutorResult;
    const first = followResume(asked('r1'));
    first.begin('r3');
    expect(await first.result(Promise.resolve(done))).toBe(done);
    expect(isAskedAgain(done)).toBe(false);

    const second = followResume(asked('r1'));
    second.begin('r4');
    const other = new Error('something else');
    await expect(second.result(Promise.reject(other))).rejects.toBe(other);
    expect(second.cameTooEarly(other)).toBe(false);
    // Too early, and then something else broke: that is a failure.
    const third = followResume(asked('r1'));
    third.begin('r5');
    leaveSignInOpen('r5', question, undefined);
    await expect(third.result(Promise.reject(other))).rejects.toBe(other);
    expect(['r3', 'r4', 'r5'].some(leavesSignInOpen)).toBe(false);
  });
});

describe('leaveSignInOpen', () => {
  it('makes an error that says what to do, and never has the link', () => {
    const error = leaveSignInOpen('nobody follows this run', question, undefined);
    expect(error).toMatchObject({ name: 'SignInStillOpenError', code: 'ERR_SIGN_IN_STILL_OPEN' });
    expect(error.message).toContain("the sign-in for 'bank' is not done yet, so 'pay' did not run");
    expect(error.message).toContain('{ approved: false }');
    const all = Reflect.ownKeys(error).map((key) => String(Reflect.get(error, key)));
    expect(all.join(' ')).not.toContain('SECRET');
    expect(leavesSignInOpen('nobody follows this run')).toBe(false);
  });
});

describe('isSamePause', () => {
  it('is about the execution that asked', () => {
    expect(isSamePause(asked('r1'), asked('r1'))).toBe(true);
    expect(isSamePause(asked('r1'), asked('r2'))).toBe(false);
    // Two branches that paused in one run are two questions.
    expect(isSamePause(asked('r1'), asked('r1', 'two/ToolCalls#5'))).toBe(false);
  });

  it('is unknown, so false, for a pause that does not name its execution', () => {
    const { pausedExecution: _, ...unnamed } = asked('r1') as FlowchartCheckpoint;
    expect(isSamePause(unnamed as never, unnamed as never)).toBe(false);
    expect(isSamePause(asked('r1'), unnamed as never)).toBe(false);
  });
});
