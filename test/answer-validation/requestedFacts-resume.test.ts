import { afterEach, describe, expect, it } from 'vitest';
import {
  Agent,
  type AnswerValidationOptions,
  askHuman,
  defineTool,
  isPaused,
  RunCheckpointError,
} from '../../src/index.js';
import { mock } from '../../src/providers.js';

type Plan = NonNullable<AnswerValidationOptions['requestedFacts']>;
const temperature = {
  field: 'tempF',
  origin: 'app',
  checkId: 'temperature',
  tool: 'weather',
} as const;
const rain = {
  field: 'rain',
  origin: 'model',
  checkId: 'precipitation',
  tool: 'weather',
  time: { scope: 'forecast-day-1', checkId: 'forecast-period' },
} as const;
const initial: Plan = {
  requestId: 'selection-r3',
  source: 'user-confirmed',
  items: [temperature, rain],
};
const revised: Plan = { ...initial, requestId: 'selection-r4' };
const shorter: Plan = { ...initial, items: [temperature] };
const answer = '{"tempF":72}';
const idle = { provider: 0, tool: 0, validate: 0 };
const agents: Agent[] = [];

afterEach(async () => {
  for (const agent of agents.splice(0)) await agent.shutdown();
});

function setup(
  requestedFacts: Plan | undefined,
  mapping: { entity?: string; field?: string } = {},
  ...steps: ('ask' | 'weather' | 'fail')[]
) {
  const calls = { ...idle };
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
    .claims({
      tempF: { entity: 'station-a', field: 'tempF' },
      rain: { entity: 'station-a', field: 'rain', ...mapping },
    })
    .answerValidation({
      id: 'station',
      version: '1',
      mode: 'observe',
      agentChecks: ['claims'],
      ...(requestedFacts && { requestedFacts }),
      validate(candidate) {
        calls.validate++;
        return {
          checks: [
            {
              id: 'temperature',
              path: '/tempF',
              disposition: JSON.stringify(candidate) === answer ? 'checked-pass' : 'checked-fail',
            },
          ],
        };
      },
    })
    .tools(
      ['ask', 'weather'].map((name) =>
        defineTool({
          name,
          description: 'Read the station or request confirmation.',
          inputSchema: { type: 'object', properties: {} },
          execute() {
            calls.tool++;
            return name === 'ask' ? askHuman({ question: 'Continue?' }) : '72';
          },
        }),
      ),
    )
    .build();
  agents.push(agent);
  return { agent, calls };
}

async function pause(plan?: Plan) {
  const outcome = await setup(plan, {}, 'ask').agent.run('Read the station.');
  if (!isPaused(outcome)) throw new Error('Expected a paused request.');
  return JSON.parse(JSON.stringify(outcome.checkpoint));
}

describe('requested facts on a saved turn', () => {
  it('refuses a changed request before work and resumes the original', async () => {
    const stored = await pause(initial);
    expect(stored.sharedState.verificationPlanPin).toMatch(/^[a-f0-9]{64}$/u);
    for (const text of [initial.requestId, rain.time.scope, 'station-a'])
      expect(JSON.stringify(stored)).not.toContain(text);
    for (const other of [
      setup(undefined),
      setup(revised),
      setup(shorter),
      setup(initial, { entity: 'station-b' }),
      setup(initial, { field: 'rainfall' }),
      setup({ ...initial, source: 'app' }),
      setup({ ...initial, items: [temperature, { ...rain, origin: 'user' }] }),
      setup({
        ...initial,
        items: [temperature, { ...rain, time: { ...rain.time, scope: 'forecast-day-2' } }],
      }),
    ]) {
      await expect(other.agent.resume(stored, 'Yes')).rejects.toThrow(/verification plan/);
      expect(other.calls).toEqual(idle);
    }
    const fresh = setup(structuredClone(initial));
    await expect(fresh.agent.resume(stored, 'Yes')).resolves.toBe(answer);
    expect(fresh.calls).toEqual({ provider: 1, tool: 0, validate: 1 });
    expect(fresh.agent.answerValidation()?.requestedFacts).toMatchObject({
      source: 'user-confirmed',
      items: [
        { field: 'tempF', origin: 'app' },
        { field: 'rain', origin: 'model' },
      ],
    });
    expect(fresh.agent.checkpoint()).toHaveProperty(
      'verificationPlanPin',
      stored.sharedState.verificationPlanPin,
    );
  });

  it('cannot add requested facts to an ordinary pause', async () => {
    const stored = await pause();
    expect(stored.sharedState).not.toHaveProperty('verificationPlanPin');
    const other = setup(initial);
    await expect(other.agent.resume(stored, 'Yes')).rejects.toThrow(/verification plan/);
    expect(other.calls).toEqual(idle);
    await expect(setup(undefined).agent.resume(stored, 'Yes')).resolves.toBe(answer);
  });

  it('allows a new user turn to replace the list or drop it', async () => {
    const prior = setup(initial);
    await prior.agent.run('Read the station.');
    const stored = JSON.parse(JSON.stringify(prior.agent.checkpoint()));
    const next = setup({ ...shorter, requestId: 'next' });
    await expect(next.agent.run({ message: 'Temperature?', continueFrom: stored })).resolves.toBe(
      answer,
    );
    expect(next.agent.answerValidation()?.requestedFacts?.items.map((item) => item.field)).toEqual([
      'tempF',
    ]);
    const pin = next.agent.getLastSnapshot()?.sharedState.verificationPlanPin;
    expect(pin).toMatch(/^[a-f0-9]{64}$/u);
    expect(pin).not.toBe(stored.verificationPlanPin);
    const ordinary = setup(undefined);
    await ordinary.agent.run({ message: 'Again?', continueFrom: next.agent.checkpoint() });
    expect(ordinary.agent.answerValidation()).not.toHaveProperty('requestedFacts');
    expect(ordinary.agent.checkpoint()).not.toHaveProperty('verificationPlanPin');
  });

  it('requires the same list after a crash without repeating the prior tool call', async () => {
    const start = setup(initial, {}, 'weather', 'fail');
    const error = await start.agent.run('Read the station.').catch((cause: unknown) => cause);
    if (!(error instanceof RunCheckpointError)) throw new Error('Expected a crash checkpoint.');
    expect(start.calls.tool).toBe(1);
    const stored = JSON.parse(JSON.stringify(error.checkpoint));
    expect(stored.verificationPlanPin).toMatch(/^[a-f0-9]{64}$/u);
    for (const other of [setup(shorter), setup(undefined)]) {
      await expect(other.agent.resumeOnError(stored)).rejects.toThrow(/verification plan/);
      expect(other.calls).toEqual(idle);
    }
    const fresh = setup(initial);
    await expect(fresh.agent.resumeOnError(stored)).resolves.toBe(answer);
    expect(fresh.calls).toEqual({ provider: 1, tool: 0, validate: 1 });
    expect(fresh.agent.answerValidation()?.requestedFacts).toMatchObject({
      source: 'user-confirmed',
      items: [{ field: 'tempF' }, { field: 'rain' }],
    });
  });
});
