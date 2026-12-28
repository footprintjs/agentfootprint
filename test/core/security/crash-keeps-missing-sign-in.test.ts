/**
 * Security — a crash does not make the library forget that a sign-in is missing.
 *
 * With `onAuthorizationRequired: 'tell-model'` a turn that still misses a sign-in ends with
 * `CredentialConsentRequiredError`, not with the model's answer. `resumeOnError` takes a crashed turn up again, often
 * in another process. The saved run now says which sign-ins are missing, so the retried turn ends the same way.
 * It says the service, the tool and the pass, never the link: whoever holds the link can finish the sign-in.
 */
import { describe, expect, it } from 'vitest';

import { CredentialConsentRequiredError } from '../../../src/identity.js';
import {
  Agent,
  defineTool,
  RunCheckpointError,
  type AgentRunCheckpoint,
} from '../../../src/index.js';

const SECRET = 'SECRET_STATE';
const SESSION = 'SECRET_SESSION';
const link = (n: number) => `https://bank.example/authorize?state=${SECRET}_${n}`;

type Step = readonly string[] | 'answer' | 'model down';
/** What outlives a process: who signed in, how many links were given, and which tools ran. */
const newWorld = () => ({ signedIn: [] as string[], links: 0, ran: [] as string[] });
type World = ReturnType<typeof newWorld>;

const modes = [undefined, 'classic', 'dynamic', 'dynamic-grouped', 'dynamic-whole-pass'] as const;
type Mode = (typeof modes)[number];

/** A NEW agent, as after a restart. Its model plays `script`; `look_up` and `ship` need a sign-in. */
function agentFor(world: World, mode: Mode, script: readonly Step[], stop?: AbortController) {
  let turn = 0;
  const builder = Agent.create({
    provider: {
      name: 'mock',
      complete: async () => {
        const step = script[Math.min(turn, script.length - 1)]!;
        turn += 1;
        if (step === 'model down') throw new Error(step);
        const calls = step === 'answer' ? [] : step;
        return {
          content: step === 'answer' ? 'all done' : '',
          toolCalls: calls.map((name, i) => ({ id: `${name}-${turn}-${i}`, name, args: {} })),
          usage: { input: 1, output: 1 },
          stopReason: step === 'answer' ? 'stop' : 'tool_use',
        };
      },
    },
    model: 'mock',
    ...(mode !== undefined && { reactMode: mode }),
    onAuthorizationRequired: 'tell-model',
    credentials: {
      name: 'vault',
      getCredential: async ({ service }: { service: string }) => {
        if (world.signedIn.includes(service))
          return { status: 'issued', credential: { kind: 'bearer', token: 'TOKEN' } } as const;
        world.links += 1;
        return {
          status: 'authorization-required',
          authorizationUrl: link(world.links),
          sessionId: SESSION,
        } as const;
      },
    },
  } as never).system('Help.');
  const needs: Record<string, string> = { look_up: 'bank', ship: 'shop' };
  for (const name of ['look_up', 'ship', 'other', 'stop'])
    builder.tool(
      defineTool({
        name,
        description: name,
        inputSchema: { type: 'object', properties: {} },
        ...(needs[name] !== undefined && { needs: { credential: needs[name] } }),
        execute: async () => {
          world.ran.push(name);
          if (name === 'stop') stop?.abort(new Error('time is up'));
          return `${name} is done`;
        },
      } as never),
    );
  return builder.build();
}

const failureOf = (run: Promise<unknown>): Promise<unknown> =>
  run.then(
    (value) => expect.fail(`the run went on: ${JSON.stringify(value)}`),
    (error: unknown) => error,
  );

/** The checkpoint of a failed run, as the store of another process hands it back. */
async function savedAfter(run: Promise<unknown>): Promise<AgentRunCheckpoint> {
  const error = await failureOf(run);
  expect(error).toBeInstanceOf(RunCheckpointError);
  return JSON.parse(JSON.stringify((error as RunCheckpointError).checkpoint));
}

const crash = (world: World, mode: Mode, script: readonly Step[]) =>
  savedAfter(agentFor(world, mode, [...script, 'model down']).run({ message: 'go' }));

async function expectSignInMissing(run: Promise<unknown>, expected: object): Promise<void> {
  const error = await failureOf(run);
  expect(error).toBeInstanceOf(CredentialConsentRequiredError);
  expect(error).toMatchObject(expected);
}

describe.each(modes)('after a crash, reactMode %s', (mode) => {
  it('a model that only answers does not finish the turn', async () => {
    const world = newWorld();
    const saved = await crash(world, mode, [['look_up']]);
    expect(saved.missingSignIns).toEqual([
      { id: expect.any(String), service: 'bank', tool: 'look_up', iteration: 1 },
    ]);
    await expectSignInMissing(agentFor(world, mode, ['answer']).resumeOnError(saved), {
      service: 'bank',
      tool: 'look_up',
      iteration: 1,
      authorizationUrl: '',
      sessionId: '',
    });
    expect(world.ran).toEqual([]);
  });

  it('the turn finishes when the person signed in and the tool is called again', async () => {
    const world = newWorld();
    const saved = await crash(world, mode, [['look_up']]);
    world.signedIn = ['bank'];
    const retry = agentFor(world, mode, [['look_up'], 'answer']).resumeOnError(saved);
    expect(await retry).toContain('all done');
    expect(world.ran).toEqual(['look_up']);
  });

  it('a call that is refused again gives the new link', async () => {
    const world = newWorld();
    const saved = await crash(world, mode, [['look_up']]);
    const retry = agentFor(world, mode, [['look_up'], 'answer']).resumeOnError(saved);
    await expectSignInMissing(retry, { service: 'bank', authorizationUrl: link(2) });
  });

  it('a later pass, and more crashes, keep every missing sign-in', async () => {
    const world = newWorld();
    const first = await crash(world, mode, [['look_up'], ['other']]);
    expect(first.missingSignIns).toMatchObject([{ service: 'bank', iteration: 1 }]);
    const second = await savedAfter(
      agentFor(world, mode, [['ship'], 'model down']).resumeOnError(first),
    );
    expect(second.missingSignIns).toMatchObject([{ service: 'bank' }, { service: 'shop' }]);

    const third = await savedAfter(
      agentFor(world, mode, [['other'], 'model down']).resumeOnError(second),
    );
    expect(third.missingSignIns).toEqual(second.missingSignIns);

    // One of the two is not enough.
    world.signedIn = ['bank'];
    const one = agentFor(world, mode, [['look_up'], 'answer']).resumeOnError(second);
    await expectSignInMissing(one, { service: 'shop', authorizationUrl: '' });
    world.signedIn = ['bank', 'shop'];
    const both = agentFor(world, mode, [['look_up', 'ship'], 'answer']).resumeOnError(second);
    expect(await both).toContain('all done');
  });

  it('the saved run has no link, and a run that misses nothing has no new field', async () => {
    const world = newWorld();
    const text = JSON.stringify(await crash(world, mode, [['look_up']]));
    expect(text).toContain('missingSignIns');
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain(SESSION);
    expect(await crash(world, mode, [['other']])).not.toHaveProperty('missingSignIns');
    world.signedIn = ['bank'];
    expect(await crash(world, mode, [['look_up']])).not.toHaveProperty('missingSignIns');
  });

  it('a sign-in that arrived before the crash is not missing', async () => {
    const world = newWorld();
    const saved = await crash(world, mode, [['look_up']]);
    world.signedIn = ['bank'];
    const again = await savedAfter(
      agentFor(world, mode, [['look_up'], 'model down']).resumeOnError(saved),
    );
    expect(again).not.toHaveProperty('missingSignIns');
    expect(await agentFor(world, mode, ['answer']).resumeOnError(again)).toContain('all done');
  });

  it('a pass that is cut off keeps what the passes before it missed, and what it missed itself', async () => {
    const [world, stop] = [newWorld(), new AbortController()];
    const run = agentFor(world, mode, [['look_up'], ['ship', 'stop'], 'answer'], stop);
    const saved = await savedAfter(run.run({ message: 'go' }, { signal: stop.signal }));
    expect(saved.lastCompletedIteration).toBe(1);
    expect(saved.missingSignIns).toMatchObject([
      { service: 'bank', iteration: 1 },
      { service: 'shop', iteration: 2 },
    ]);
    const retry = agentFor(world, mode, ['answer']).resumeOnError(saved);
    await expectSignInMissing(retry, { service: 'bank' });
  });

  it.each(['agentfootprint.stream.tool_end', 'agentfootprint.agent.iteration_end'] as const)(
    'a listener that stops the run on %s does not lose it: the pass is saved, and so is the sign-in',
    async (event) => {
      const [world, stop] = [newWorld(), new AbortController()];
      const agent = agentFor(world, mode, [['look_up'], 'answer']);
      agent.on(event, () => stop.abort(new Error('one step only')));
      const saved = await savedAfter(agent.run({ message: 'go' }, { signal: stop.signal }));
      expect(saved.lastCompletedIteration).toBe(1);
      expect(JSON.stringify(saved.history)).toContain('authorization required');
      const retry = agentFor(world, mode, ['answer']).resumeOnError(saved);
      await expectSignInMissing(retry, { service: 'bank', authorizationUrl: '' });
    },
  );

  it('a sign-in that only the pass that was cut off got is still missing in the saved conversation', async () => {
    const [world, stop] = [newWorld(), new AbortController()];
    const agent = agentFor(world, mode, [['look_up'], ['look_up', 'stop'], 'answer'], stop);
    agent.on('agentfootprint.agent.iteration_end', () => (world.signedIn = ['bank']));
    const saved = await savedAfter(agent.run({ message: 'go' }, { signal: stop.signal }));
    expect(saved.lastCompletedIteration).toBe(1);
    expect(saved.missingSignIns).toMatchObject([{ service: 'bank', iteration: 1 }]);
    const only = agentFor(world, mode, ['answer']).resumeOnError(saved);
    await expectSignInMissing(only, { service: 'bank' });
    const calls = agentFor(world, mode, [['look_up'], 'answer']).resumeOnError(saved);
    expect(await calls).toContain('all done');
  });
});

describe('only the retry of the same turn reads it', () => {
  it('the next message of the person starts a turn that misses nothing yet', async () => {
    const world = newWorld();
    const saved = await crash(world, undefined, [['look_up']]);
    const next = agentFor(world, undefined, ['answer']);
    expect(await next.run({ message: 'never mind', continueFrom: saved })).toContain('all done');

    const same = agentFor(world, undefined, [['look_up'], 'model down', 'answer']);
    await failureOf(same.run({ message: 'go' }));
    expect(await same.followUp('never mind')).toContain('all done');
  });

  it('a new turn that crashes too does not save what the turn before it missed', async () => {
    const world = newWorld();
    const saved = await crash(world, undefined, [['look_up']]);
    const next = agentFor(world, undefined, [['other'], 'model down']);
    const again = await savedAfter(next.run({ message: 'never mind', continueFrom: saved }));
    expect(again).not.toHaveProperty('missingSignIns');
    expect(await agentFor(world, undefined, ['answer']).resumeOnError(again)).toContain('all done');
  });

  it('it does not stay on the agent that retried', async () => {
    const world = newWorld();
    const saved = await crash(world, undefined, [['look_up']]);
    const agent = agentFor(world, undefined, ['answer']);
    await expectSignInMissing(agent.resumeOnError(saved), { service: 'bank' });
    expect(await agent.run({ message: 'hello' })).toContain('all done');
  });

  it('agent.checkpoint() is made for the next message and does not have it', async () => {
    const world = newWorld();
    const agent = agentFor(world, undefined, [['look_up'], 'model down']);
    await failureOf(agent.run({ message: 'go' }));
    expect(agent.checkpoint()).toBeDefined();
    expect(agent.checkpoint()).not.toHaveProperty('missingSignIns');
  });
});

it('what the caller does to the saved run after the call changes nothing', async () => {
  const world = newWorld();
  // Without the other private field too, so that this one alone is enough to make the library take its own copy.
  const { toolTurnEvidence: _other, ...saved } = await crash(world, undefined, [['look_up']]);
  const retry = agentFor(world, undefined, ['answer']).resumeOnError(saved);
  (saved.missingSignIns as unknown[]).length = 0;
  await expectSignInMissing(retry, { service: 'bank' });
});

it('a saved run with a damaged list is refused, before a model or a tool runs', async () => {
  const world = newWorld();
  const saved = await crash(world, undefined, [['look_up']]);
  const damaged = { ...saved, missingSignIns: [{ service: 'bank' }] } as never;
  const agent = () => agentFor(world, undefined, [['other'], 'answer']);
  for (const run of [
    () => agent().resumeOnError(damaged),
    () => agent().run({ message: 'next', continueFrom: damaged }),
  ])
    await expect((async () => run())()).rejects.toThrow('checkpoint missingSignIns must be a list');
  expect(world.ran).toEqual([]);
});
