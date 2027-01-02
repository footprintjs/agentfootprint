import { afterEach, describe, expect, it } from 'vitest';
import { Agent, askHuman, defineTool, isPaused, RunCheckpointError } from '../../index.js';
import { mock } from '../../llm-providers.js';
import type { AnswerValidationOptions } from '../../answer-validation/types.js';
import { routeVerification } from '../../answer-validation/verification/index.js';

const initial = { revision: 'source-v1', verifier: 'status@1' };
const changed = { ...initial, revision: 'source-v2' };
const rerouted = { ...initial, verifier: 'status@2' };
const digest = /^[a-f0-9]{64}$/u;
const answer = '{"status":"ok"}';
const agents: Agent[] = [];
afterEach(async () => {
  for (const agent of agents.splice(0)) await agent.shutdown();
});

/** Identical validator name and version on every build. Only the host's plan differs. */
function setup(plan?: typeof initial, ...steps: ('ask' | 'read' | 'fail')[]) {
  const calls = { provider: 0, tool: 0, validate: 0, compare: 0 };
  const base: AnswerValidationOptions = {
    id: 'review',
    version: '1',
    mode: 'observe',
    validate() {
      calls.validate++;
      return { checks: [{ id: 'status', disposition: 'checked-pass' }] };
    },
  };
  const selector = { kind: 'status', scope: 'device', contract: 'status-v1' };
  const config = plan
    ? routeVerification({
        base,
        task: 'inspect',
        revision: plan.revision,
        obligations: [{ ...selector, id: 'current', path: '/status' }],
        routes: [{ ...selector, task: 'inspect', verifier: plan.verifier, timeoutMs: 500 }],
        verifiers: [
          {
            key: plan.verifier,
            shows: 'support',
            reasons: ['equal'],
            compare() {
              calls.compare++;
              return { disposition: 'checked-pass', reason: 'equal' };
            },
          },
        ],
        allowed: () => true,
        read: () => ({ occurrence: 'host-read', revision: plan.revision, data: 'ok' }),
        admit: ({ value, evidence }) => value === evidence.data,
      })
    : base;
  const agent = Agent.create({
    model: 'mock',
    provider: mock({
      respond() {
        const step = steps[calls.provider++];
        if (step === 'fail') throw new Error('Provider offline');
        if (!step) return answer;
        return { toolCalls: [{ id: String(calls.provider), name: step, args: {} }] };
      },
    }),
  })
    .outputSchema({ parse: (value) => value })
    .answerValidation(config)
    .tools(
      ['ask', 'read'].map((name) =>
        defineTool({
          name,
          description: 'Look up status or ask for confirmation.',
          inputSchema: { type: 'object', properties: {} },
          execute() {
            calls.tool++;
            return name === 'ask' ? askHuman({ question: 'Continue?' }) : 'ok';
          },
        }),
      ),
    )
    .build();
  agents.push(agent);
  return { agent, calls };
}

async function pause(plan?: typeof initial) {
  const paused = await setup(plan, 'ask').agent.run('Start');
  if (!isPaused(paused)) throw Error('Expected a paused run.');
  return JSON.parse(JSON.stringify(paused.checkpoint));
}

async function crash(plan?: typeof initial) {
  const { agent } = setup(plan, 'read', 'fail');
  const error = await agent.run('Start').catch((cause: unknown) => cause);
  if (!(error instanceof RunCheckpointError)) throw Error('Expected a crash checkpoint.');
  return JSON.parse(JSON.stringify(error.checkpoint));
}

const idle = { provider: 0, tool: 0, validate: 0, compare: 0 };

describe('host verification plan on a saved request', () => {
  it('declines a changed or absent plan before consuming a pause and accepts the original plan', async () => {
    const stored = await pause(initial);
    expect(stored.sharedState.verificationPlanPin).toMatch(digest);
    expect(JSON.stringify(stored)).not.toContain(initial.revision);
    expect(JSON.stringify(stored)).not.toContain(initial.verifier);
    for (const other of [setup(changed), setup(rerouted), setup()]) {
      await expect(other.agent.resume(stored, 'Yes')).rejects.toThrow(/verification plan/);
      expect(other.calls).toEqual(idle);
    }
    const fresh = setup(initial);
    await expect(fresh.agent.resume(stored, 'Yes')).resolves.toBe(answer);
    expect(fresh.calls).toEqual({ provider: 1, tool: 0, validate: 1, compare: 1 });
    expect(fresh.agent.answerValidation()?.status).toBe('passed');
    expect(fresh.agent.checkpoint()).toHaveProperty(
      'verificationPlanPin',
      stored.sharedState.verificationPlanPin,
    );
  });

  it('checks a failed request on every retry without repeating a committed tool call', async () => {
    const stored = await crash(initial);
    expect(stored.verificationPlanPin).toMatch(digest);
    for (const other of [setup(changed), setup(rerouted), setup()]) {
      await expect(other.agent.resumeOnError(stored)).rejects.toThrow(/verification plan/);
      expect(other.calls).toEqual(idle);
    }
    const fresh = setup(initial);
    await expect(fresh.agent.resumeOnError(stored)).resolves.toBe(answer);
    expect(fresh.calls).toEqual({ provider: 1, tool: 0, validate: 1, compare: 1 });
    expect(fresh.agent.answerValidation()?.status).toBe('passed');
    expect(fresh.agent.getLastSnapshot()?.sharedState).toHaveProperty(
      'verificationPlanPin',
      stored.verificationPlanPin,
    );
  });

  it('leaves unpinned checkpoints unchanged and refuses to add a plan mid-request', async () => {
    const paused = await pause();
    const failed = await crash();
    expect(paused.sharedState).not.toHaveProperty('verificationPlanPin');
    expect(failed).not.toHaveProperty('verificationPlanPin');
    const added = setup(initial);
    await expect(added.agent.resume(paused, 'Yes')).rejects.toThrow(/verification plan/);
    await expect(added.agent.resumeOnError(failed)).rejects.toThrow(/verification plan/);
    expect(added.calls).toEqual(idle);
    await expect(setup().agent.resume(paused, 'Yes')).resolves.toBe(answer);
    await expect(setup().agent.resumeOnError(failed)).resolves.toBe(answer);
  });

  it('keeps the original selection when a retry pauses for a person', async () => {
    const failed = await crash(initial);
    const retried = setup(initial, 'ask');
    const paused = await retried.agent.resumeOnError(failed);
    if (!isPaused(paused)) throw Error('Expected a paused retry.');
    const stored = JSON.parse(JSON.stringify(paused.checkpoint));
    expect(stored.sharedState.verificationPlanPin).toBe(failed.verificationPlanPin);
    const other = setup(rerouted);
    await expect(other.agent.resume(stored, 'Yes')).rejects.toThrow(/verification plan/);
    expect(other.calls).toEqual(idle);
    const restored = setup(initial);
    await expect(restored.agent.resume(stored, 'Yes')).resolves.toBe(answer);
    expect(restored.calls.compare).toBe(1);
  });

  it('starts a new turn with its own selection or none', async () => {
    let prior = setup(initial);
    await prior.agent.run('Question');
    for (const plan of [changed, undefined, initial]) {
      const next = setup(plan);
      const stored = JSON.parse(JSON.stringify(prior.agent.checkpoint()));
      await expect(next.agent.run({ message: 'Next', continueFrom: stored })).resolves.toBe(answer);
      expect(next.calls.validate).toBe(1);
      expect(next.calls.compare).toBe(plan ? 1 : 0);
      if (plan) {
        const pin = next.agent.getLastSnapshot()?.sharedState.verificationPlanPin;
        expect(pin).toMatch(digest);
        expect(pin).not.toBe(stored.verificationPlanPin);
        expect(next.agent.checkpoint()).toHaveProperty('verificationPlanPin', pin);
      } else expect(next.agent.checkpoint()).not.toHaveProperty('verificationPlanPin');
      prior = next;
    }
  });

  it('rejects malformed or computed fields without reading them on either recovery path', async () => {
    const paused = await pause(initial);
    const failed = await crash(initial);
    const fresh = setup(initial);
    const pin = failed.verificationPlanPin;
    let reads = 0;
    for (const descriptor of [
      { value: 'A'.repeat(64) },
      { value: pin, enumerable: false },
      { value: null },
      {
        get: () => {
          reads++;
          return pin;
        },
      },
    ]) {
      for (const state of [paused.sharedState, failed])
        Object.defineProperty(state, 'verificationPlanPin', { enumerable: true, ...descriptor });
      await expect(fresh.agent.resume(paused, 'Yes')).rejects.toThrow(/verification plan/);
      await expect(fresh.agent.resumeOnError(failed)).rejects.toThrow(/verification plan/);
    }
    expect(reads).toBe(0);
    expect(fresh.calls).toEqual(idle);
  });
});
