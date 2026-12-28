/**
 * Security — the link of a missing sign-in is on the error that the caller gets, and on no error that a watcher gets.
 *
 *   a member's sign-in is missing ──▶ the flow throws inside its chart ──▶ the engine hands that error to every recorder
 *                                                                    └──▶ the caller of `run()` gets it with the link
 *
 * Whoever holds the link can finish the sign-in. The error never printed it, but code that read `authorizationUrl` got it.
 * So these tests read it, on every error that a watcher can reach, during the run and after it.
 */
import { flowChart, FlowChartExecutor } from 'footprintjs';
import { describe, expect, it } from 'vitest';

import { CredentialConsentRequiredError } from '../../../src/identity.js';
import { GatewayAuthorizationRequiredError } from '../../../src/mcp/gatewayTransport.js';
import {
  Agent,
  checkInApproved,
  Conditional,
  defineTool,
  flowchartAsTool,
  graph,
  isPaused,
  Loop,
  Parallel,
  runbookAsTool,
  RunCheckpointError,
  Sequence,
  workflow,
  type Runner,
} from '../../../src/index.js';
import type { LLMProvider } from '../../../src/provider-contract/types.js';
import { pausedRequest } from '../../helpers/pausedRequest.js';

const LINK = 'https://bank.example/authorize?state=SECRET_STATE';
const SESSION = 'SECRET_SESSION';
/** This event has always named the provider's session, and never the link. */
const ASKED = 'agentfootprint.credential.authorization_required';

const calls = (tool: string | undefined, content = 'over'): LLMProvider => ({
  name: 'mock',
  complete: async ({ messages }) => {
    const over = tool === undefined || messages.some(({ role }) => role === 'tool');
    return {
      content: over ? content : '',
      toolCalls: over ? [] : [{ id: 'call-1', name: tool, args: {} }],
      usage: { input: 1, output: 1 },
      stopReason: over ? 'stop' : 'tool_use',
    };
  },
});

/** An agent that finishes its turn although its one tool still needs a sign-in. With `'pause'` it asks for it. */
const misses = (onAuthorizationRequired: 'tell-model' | 'pause' = 'tell-model') =>
  Agent.create({
    provider: calls('look_up'),
    model: 'mock',
    onAuthorizationRequired,
    credentials: {
      name: 'vault',
      getCredential: async () => ({
        status: 'authorization-required',
        authorizationUrl: LINK,
        sessionId: SESSION,
      }),
    },
  } as never)
    .tool(
      defineTool({
        name: 'look_up',
        description: 'looks something up',
        inputSchema: { type: 'object', properties: {} },
        needs: { credential: 'bank' },
        execute: () => 'never',
      } as never),
    )
    .build();
const plain = () => Agent.create({ provider: calls(undefined), model: 'mock' }).build();

const strict = (id: string, first: Runner) =>
  Parallel.create({ id })
    .branch('one', first as never)
    .branch('two', plain())
    .mergeWithFn(() => 'merged')
    .build();

const FLOWS: Record<string, () => unknown> = {
  'an agent': () => misses(),
  'a Sequence': () => Sequence.create().step('one', misses()).step('two', plain()).build(),
  'the last step of a Sequence': () =>
    Sequence.create().step('one', plain()).step('two', misses()).build(),
  'a Parallel': () => strict('p', misses()),
  'a Parallel that needs the branch': () =>
    Parallel.create({ id: 'p' })
      .branch('one', misses(), { required: true })
      .branch('two', plain())
      .mergeOutcomesWithFn(() => 'merged')
      .build(),
  'a graph of one node': () => graph({ nodes: [{ id: 'one', runner: misses() }], edges: [] }),
  'a graph of two nodes': () =>
    graph({
      nodes: [
        { id: 'one', runner: misses() },
        { id: 'two', runner: plain() },
      ],
      edges: [],
    }),
  'a Conditional': () =>
    Conditional.create()
      .when('one', () => true, misses())
      .otherwise('two', plain())
      .build(),
  'a Loop': () => Loop.create().repeat(misses()).times(2).build(),
  'a workflow': () => workflow(misses(), plain()),
  'a Sequence in a Parallel': () =>
    strict('p', Sequence.create().step('one', misses()).step('two', plain()).build() as never),
  'a Parallel in a Sequence': () =>
    Sequence.create().step('one', strict('p', misses())).step('two', plain()).build(),
};

/** Where the link or the session id is in what a watcher was given, read as code would read it. */
function secretsIn(seen: unknown): string[] {
  const found: string[] = [];
  const done = new Set<object>();
  const visit = (value: unknown, path: string, secrets = [LINK, SESSION]): void => {
    if (typeof value === 'string') {
      if (secrets.some((secret) => value.includes(secret))) found.push(path);
      return;
    }
    if (value === null || typeof value !== 'object' || done.has(value)) return;
    done.add(value);
    const { name: event, type = event } = value as { name?: unknown; type?: unknown };
    const looked = type === ASKED ? [LINK] : secrets;
    const names = new Set<string>(Object.getOwnPropertyNames(value));
    // An accessor of the class is not on the object itself.
    if (value instanceof Error)
      for (const name of ['authorizationUrl', 'sessionId', 'cause', 'errors']) names.add(name);
    if (value instanceof Map)
      for (const [key, one] of value) visit(one, `${path}.${String(key)}`, looked);
    for (const name of names) {
      let read: unknown;
      try {
        read = (value as Record<string, unknown>)[name];
      } catch {
        continue;
      }
      visit(read, `${path}.${name}`, looked);
    }
  };
  visit(seen, 'event');
  return found;
}

const HOOKS = [
  'onRunStart',
  'onRunEnd',
  'onRunFailed',
  'onError',
  'onBreak',
  'onPause',
  'onResume',
  'onEmit',
  'onCommit',
  'onRead',
  'onWrite',
  'onStageStart',
  'onStageEnd',
  'onStageExecuted',
  'onAttempt',
  'onStageRetry',
  'onDecision',
  'onSelected',
  'onFork',
  'onNext',
  'onLoop',
  'onSubflowEntry',
  'onSubflowExit',
] as const;

interface Watched {
  attach(recorder: object): unknown;
  on(type: string, listener: (event: unknown) => void): unknown;
  run(input: { message: string }): Promise<unknown>;
  getLastSnapshot?(): unknown;
}

const watcher = (seen: unknown[], delivery?: 'deferred') => ({
  id: `watcher-${delivery ?? 'inline'}`,
  ...(delivery && { delivery }),
  ...Object.fromEntries(
    HOOKS.map((hook) => [hook, (event: unknown) => void seen.push([hook, event])]),
  ),
});

function consentErrorIn(error: unknown): CredentialConsentRequiredError | undefined {
  for (let at = error; at instanceof Error; at = at.cause)
    if (at instanceof CredentialConsentRequiredError) return at;
  return undefined;
}

describe.each(Object.entries(FLOWS))('a missing sign-in in %s', (_name, build) => {
  it.each(['inline', 'deferred'] as const)(
    'gives the link to the caller, and to no watcher (%s)',
    async (tier) => {
      const runner = build() as Watched;
      const seen: unknown[] = [];
      runner.attach(watcher(seen, tier === 'deferred' ? tier : undefined));
      runner.on('*', (event) => void seen.push(['on', event]));

      const thrown = await runner.run({ message: 'go' }).then(
        () => undefined,
        (error: unknown) => error,
      );
      const during = secretsIn(seen);

      expect(consentErrorIn(thrown)).toMatchObject({
        name: 'CredentialConsentRequiredError',
        code: 'ERR_CREDENTIAL_CONSENT_REQUIRED',
        service: 'bank',
        tool: 'look_up',
        authorizationUrl: LINK,
        sessionId: SESSION,
      });
      expect(during).toEqual([]);
      // The caller has the link now. What the watcher kept still has none.
      expect(secretsIn(seen)).toEqual([]);
      expect(secretsIn(runner.getLastSnapshot?.())).toEqual([]);
    },
  );
});

/** An agent whose tools come from a gateway that needs a sign-in on its nth listing (`mcpClient` throws this error). */
function gated(on = 1, tool?: string) {
  let listed = 0;
  return Agent.create({ provider: calls(tool), model: 'mock' })
    .toolProvider({
      id: 'gateway',
      list: () => {
        listed += 1;
        if (listed === on) throw new GatewayAuthorizationRequiredError('bank', LINK);
        return [
          defineTool({
            name: 'look_up',
            description: 'looks something up',
            inputSchema: { type: 'object', properties: {} },
            execute: () => 'found',
          } as never),
        ];
      },
    } as never)
    .build();
}

/** Runs `runner` with a watcher, and gives back what the watcher and the caller got. */
async function watched(runner: Watched, more: { conversation?: boolean } = {}) {
  const seen: unknown[] = [];
  runner.attach(watcher(seen));
  runner.on('*', (event) => void seen.push(['on', event]));
  const thrown = await runner
    .run({
      message: 'go',
      ...(more.conversation === true && { identity: { conversationId: 'c' } }),
    } as never)
    .then(
      () => undefined,
      (error: unknown) => error,
    );
  return { seen, thrown };
}

const errorsIn = (error: unknown): Error[] =>
  error instanceof Error ? [error, ...errorsIn(error.cause)] : [];

describe('the gateway of the tools needs a sign-in', () => {
  it.each<[string, () => unknown]>([
    ['an agent', () => gated()],
    ['an agent, on its second pass', () => gated(2, 'look_up')],
    ['a Sequence', () => Sequence.create().step('one', gated()).step('two', plain()).build()],
    ['a Parallel', () => strict('p', gated())],
    ['a Loop, on its second pass', () => Loop.create().repeat(gated(2)).times(3).build()],
  ])('%s: the caller gets the link, and no watcher does', async (_name, build) => {
    const { seen, thrown } = await watched(build() as Watched);
    const errors = errorsIn(thrown);
    const gateway = errors.find((error) => error instanceof GatewayAuthorizationRequiredError);
    expect(gateway).toMatchObject({
      name: 'GatewayAuthorizationRequiredError',
      code: 'ERR_GATEWAY_AUTHORIZATION_REQUIRED',
      authorizationUrl: LINK,
    });
    expect(secretsIn(seen)).toEqual([]);
  });

  it('a crash in the middle of a turn still carries its checkpoint, and the whole error as its cause', async () => {
    const { seen, thrown } = await watched(gated(2, 'look_up') as never);
    expect(thrown).toBeInstanceOf(RunCheckpointError);
    expect((thrown as RunCheckpointError).checkpoint).toBeDefined();
    expect((thrown as RunCheckpointError).cause).toMatchObject({ authorizationUrl: LINK });
    expect(
      secretsIn(JSON.parse(JSON.stringify((thrown as RunCheckpointError).checkpoint))),
    ).toEqual([]);
    expect(secretsIn(seen)).toEqual([]);
  });

  it('the same on a resume', async () => {
    let down = false;
    const build = () =>
      Sequence.create()
        .step(
          'one',
          Agent.create({
            provider: calls('ask_first'),
            model: 'mock',
          } as never)
            .tool(
              defineTool({
                name: 'ask_first',
                description: 'asks a person',
                inputSchema: { type: 'object', properties: {} },
                checkIn: 'always',
                execute: () => 'done',
              } as never),
            )
            .toolProvider({
              id: 'gateway',
              list: () => {
                if (down) throw new GatewayAuthorizationRequiredError('bank', LINK);
                return [];
              },
            } as never)
            .build(),
        )
        .step('two', plain())
        .build();
    const paused = await build().run({ message: 'go' });
    if (!isPaused(paused)) throw new Error('expected a pause');
    down = true;
    const seen: unknown[] = [];
    const resumed = build();
    resumed.attach(watcher(seen) as never);
    const thrown = await resumed
      .resume(paused.checkpoint, checkInApproved({ request: pausedRequest(paused), by: 'owner' }))
      .then(
        () => undefined,
        (error: unknown) => error,
      );
    expect(errorsIn(thrown).at(-1)).toMatchObject({ authorizationUrl: LINK });
    expect(seen.length).toBeGreaterThan(0);
    expect(secretsIn(seen)).toEqual([]);
  });
});

const INNER = {
  name: 'inner',
  description: 'runs a chart',
  inputSchema: { type: 'object', properties: {} },
};

/** A chart of the app, with an agent's chart in it. */
const chartWith = (agent: Runner) =>
  flowChart('Start', () => {}, 'start')
    .addSubFlowChartNext('member', agent.getSpec() as never, 'Member', {
      inputMapper: () => ({ message: 'go', identity: { conversationId: 'c' } }),
    })
    .build();

const CHART_TOOLS = {
  flowchartAsTool: (agent: Runner, recorders: object[]) =>
    flowchartAsTool({ ...INNER, recorders, flowchart: chartWith(agent) } as never),
  runbookAsTool: (agent: Runner, recorders: object[]) =>
    runbookAsTool({
      ...INNER,
      recorders,
      resultKind: 'verdict/observed',
      procedure: () => chartWith(agent),
    } as never),
};

describe('an agent that runs inside something of the app', () => {
  it.each(Object.entries(CHART_TOOLS))(
    'as a chart behind a tool (%s): its recorders get no link, and code that calls the tool does',
    async (_name, chartTool) => {
      const inner: unknown[] = [];
      const tool = chartTool(misses() as never, [watcher(inner)]);
      const outer = Agent.create({ provider: calls('inner'), model: 'mock' })
        .tool(tool as never)
        .build();
      const { seen } = await watched(outer as never, { conversation: true });
      expect(inner.length).toBeGreaterThan(0);
      expect(secretsIn(inner)).toEqual([]);
      expect(secretsIn(seen)).toEqual([]);

      const thrown = await Promise.resolve()
        .then(() => tool.execute({}, { toolCallId: 'c1', iteration: 1 } as never))
        .then(
          () => undefined,
          (error: unknown) => error,
        );
      expect(consentErrorIn(thrown)).toMatchObject({ authorizationUrl: LINK, sessionId: SESSION });
      expect(secretsIn(inner)).toEqual([]);
    },
  );

  it('as a member that the app mounts by hand: the flow gives the link to its caller only', async () => {
    const byHand = {
      id: 'by-hand',
      name: 'by hand',
      getSpec: () => chartWith(misses() as never),
      run: async () => '',
    };
    const flow = Sequence.create()
      .step('one', byHand as never)
      .step('two', plain())
      .build();
    const { seen, thrown } = await watched(flow as never);
    expect(consentErrorIn(thrown)).toMatchObject({ authorizationUrl: LINK, sessionId: SESSION });
    expect(secretsIn(seen)).toEqual([]);
  });

  it("with the app's own executor: the app is the caller, so the error keeps the link", async () => {
    const executor = new FlowChartExecutor(chartWith(misses() as never));
    const thrown = await executor.run({ input: {} }).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(consentErrorIn(thrown)).toMatchObject({ authorizationUrl: LINK, sessionId: SESSION });
  });

  it('a tool that runs a flow and hands its error on: no watcher of the agent gets the link', async () => {
    const outer = Agent.create({ provider: calls('inner'), model: 'mock' })
      .tool(
        defineTool({
          name: 'inner',
          description: 'runs a flow',
          inputSchema: { type: 'object', properties: {} },
          execute: () =>
            Sequence.create().step('one', misses()).step('two', plain()).build().run({
              message: 'go',
            }),
        } as never),
      )
      .build();
    const { seen } = await watched(outer as never);
    expect(secretsIn(seen)).toEqual([]);
  });
});

it('the error that a watcher gets is the same failure: class, code, message, service and tool', async () => {
  const { seen, thrown } = await watched(
    Sequence.create().step('one', misses()).step('two', plain()).build() as never,
  );
  const shown = seen
    .filter((entry): entry is [string, { structuredError?: { raw?: unknown } }] =>
      Array.isArray(entry),
    )
    .map(([, event]) => consentErrorIn(event?.structuredError?.raw))
    .filter((error) => error !== undefined);
  const given = consentErrorIn(thrown)!;
  expect(shown.length).toBeGreaterThan(0);
  for (const error of shown) {
    expect(error).not.toBe(given);
    expect(error).toBeInstanceOf(CredentialConsentRequiredError);
    expect({ ...error }).toEqual({ ...given });
    expect([error.message, error.stack]).toEqual([given.message, given.stack]);
    expect([error.authorizationUrl, error.sessionId]).toEqual(['', '']);
  }
});
