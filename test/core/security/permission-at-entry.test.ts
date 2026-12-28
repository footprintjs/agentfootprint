/**
 * Security — a permission taken back while the call waits is respected.
 *
 *   permission asked ──▶ allow ──▶ the call waits (a rule, a credential) ──▶ permission taken back ──▶ the tool starts?
 *
 * The checker's "allow" is about the moment it was given. So a call that waited for something of the app's asks again
 * as its last step before the tool starts, on every path: the model's own call, a call resumed after a person's answer
 * or a sign-in, and a call one tool makes through another. A call that waited for nothing asks once.
 */
import { describe, expect, it } from 'vitest';
import {
  Agent,
  allow,
  ask,
  checkInApproved,
  defineTool,
  inMemoryDecisionLedger,
  isPaused,
  type DecisionLedger,
  type ToolMiddleware,
} from '../../../src/index.js';
import { PolicyHaltError } from '../../../src/security/index.js';
import type {
  LLMMessage,
  LLMProvider,
  PermissionChecker,
} from '../../../src/provider-contract/types.js';
import { pausedRequest } from '../../helpers/pausedRequest.js';

/** Calls `name` once, then says that it is over. */
const callsOnce = (name: string): LLMProvider => ({
  name: 'scripted',
  complete: async ({ messages }) => {
    const answered = messages.some((message) => message.role === 'tool');
    return {
      content: answered ? 'Over.' : '',
      toolCalls: answered ? [] : [{ id: 'c1', name, args: { to: 'Ana', amount: 10 } }],
      usage: { input: 1, output: 1 },
      stopReason: answered ? 'stop' : 'tool_use',
    };
  },
});

type Verdict = Awaited<ReturnType<PermissionChecker['check']>>;
const DENIED: Verdict = { result: 'deny', rationale: 'taken back' };

/** A payment tool, a checker whose answer can change, and the steps that can wait. */
function world() {
  const state = {
    /** What the checker answers from now on. */
    verdict: { result: 'allow' } as Verdict,
    /** The answer the checker gives after the next wait of that kind. */
    during: {} as { rule?: Verdict; credential?: Verdict; ledger?: Verdict },
    signedIn: true,
    /** Every question the checker was asked: capability, target and the arguments it saw. */
    asked: [] as { capability: string; target?: string; args: unknown }[],
    paid: [] as unknown[],
  };
  const happens = (step: keyof typeof state.during): void => {
    const next = state.during[step];
    if (next !== undefined) state.verdict = next;
  };
  const checker: PermissionChecker = {
    name: 'rules',
    check: async ({ capability, target, context }) => {
      state.asked.push({ capability, ...(target !== undefined && { target }), args: context });
      return state.verdict;
    },
  };
  const credentials = {
    name: 'vault',
    getCredential: async () => {
      if (!state.signedIn)
        return {
          status: 'authorization-required' as const,
          authorizationUrl: 'https://bank.example/authorize?state=1',
          sessionId: 's1',
        };
      happens('credential');
      return { status: 'issued' as const, credential: { kind: 'bearer', token: 'T' } };
    },
  };
  /** A before-tool rule that looks something up first. */
  const slowRule: ToolMiddleware = {
    name: 'slow-rule',
    onToolCall: async () => {
      happens('rule');
      return allow();
    },
  };
  const pay = (more: object = {}) =>
    defineTool({
      name: 'pay',
      description: 'Pay someone.',
      inputSchema: {
        type: 'object',
        properties: { to: { type: 'string' }, amount: { type: 'number' } },
      },
      execute: (args: unknown) => {
        state.paid.push(args);
        return 'paid';
      },
      ...more,
    } as never);
  return { state, checker, credentials, slowRule, pay };
}

type Built = ReturnType<ReturnType<typeof Agent.create>['build']>;
const historyOf = (agent: Built): readonly LLMMessage[] =>
  (agent.getLastSnapshot()?.sharedState as { history: LLMMessage[] }).history;
const toldTheModel = (agent: Built): string | undefined =>
  historyOf(agent).find((message) => message.role === 'tool')?.content as string | undefined;

const BANK = { needs: { credential: 'bank' } };

/** A tool that pays through the payment tool. */
const composing = defineTool({
  name: 'settle',
  description: 'Settle the bill.',
  inputSchema: {
    type: 'object',
    properties: { to: { type: 'string' }, amount: { type: 'number' } },
  },
  execute: async (
    args: unknown,
    ctx: { tools?: { call(n: string, a: unknown): Promise<unknown> } },
  ) => {
    try {
      return await ctx.tools!.call('pay', args);
    } catch (error) {
      return `not paid: ${(error as Error).message}`;
    }
  },
} as never);

describe('the model’s own call', () => {
  it('does not run when the permission is taken back while the credential is fetched', async () => {
    const { state, checker, credentials, pay } = world();
    state.during.credential = DENIED;
    const agent = Agent.create({
      provider: callsOnce('pay'),
      model: 'm',
      permissionChecker: checker,
      credentials,
    } as never)
      .tool(pay(BANK))
      .build();
    const checks: unknown[] = [];
    agent.on('agentfootprint.permission.check', (event) => checks.push(event.payload.result));
    await agent.run({ message: 'go' });

    expect(state.paid).toEqual([]);
    // The model reads the checker's own words, and the record has both answers.
    expect(toldTheModel(agent)).toBe('[permission denied: taken back]');
    expect(checks).toEqual(['allow', 'deny']);
  });

  it('does not run when the permission is taken back while a before-tool rule waits', async () => {
    const { state, checker, slowRule, pay } = world();
    state.during.rule = DENIED;
    const agent = Agent.create({
      provider: callsOnce('pay'),
      model: 'm',
      permissionChecker: checker,
    } as never)
      .toolMiddleware(slowRule)
      .tool(pay())
      .build();
    await agent.run({ message: 'go' });
    expect(state.paid).toEqual([]);
    expect(toldTheModel(agent)).toBe('[permission denied: taken back]');
  });

  it('ends the run when the checker now halts it', async () => {
    const { state, checker, credentials, pay } = world();
    state.during.credential = { result: 'halt', reason: 'frozen', tellLLM: 'Payments are frozen.' };
    const agent = Agent.create({
      provider: callsOnce('pay'),
      model: 'm',
      permissionChecker: checker,
      credentials,
    } as never)
      .tool(pay(BANK))
      .build();
    await expect(agent.run({ message: 'go' })).rejects.toBeInstanceOf(PolicyHaltError);
    expect(state.paid).toEqual([]);
    expect(toldTheModel(agent)).toBe('Payments are frozen.');
  });

  it('does not run when a capability that the tool declares is taken back', async () => {
    const { state, checker, credentials, pay } = world();
    let signingAllowed = true;
    const governing: PermissionChecker = {
      ...checker,
      governs: ['external_net'],
      check: async (request) => {
        const answer = await checker.check(request);
        return request.capability === 'external_net' && !signingAllowed ? DENIED : answer;
      },
    };
    const vault = {
      ...credentials,
      getCredential: async () => {
        signingAllowed = false;
        return credentials.getCredential();
      },
    };
    const agent = Agent.create({
      provider: callsOnce('pay'),
      model: 'm',
      permissionChecker: governing,
      credentials: vault,
    } as never)
      .tool(pay({ ...BANK, capabilities: ['external_net'] }))
      .build();
    await agent.run({ message: 'go' });
    expect(state.asked.map((question) => question.capability)).toEqual([
      'tool_call',
      'external_net',
      'tool_call',
      'external_net',
    ]);
    expect(state.paid).toEqual([]);
  });

  it('runs when the permission still stands, and the last question is about the arguments that run', async () => {
    const { state, checker, credentials, pay } = world();
    const capped: ToolMiddleware = {
      name: 'cap',
      onToolCall: async ({ args }) => allow({ ...args, amount: 5 }, 'capped'),
    };
    const agent = Agent.create({
      provider: callsOnce('pay'),
      model: 'm',
      permissionChecker: checker,
      credentials,
    } as never)
      .toolMiddleware(capped)
      .tool(pay(BANK))
      .build();
    await agent.run({ message: 'go' });
    expect(state.paid).toEqual([{ to: 'Ana', amount: 5 }]);
    expect(state.asked.map((question) => question.args)).toEqual([
      { to: 'Ana', amount: 10 },
      { to: 'Ana', amount: 5 },
    ]);
  });

  it('is asked about once when it waited for nothing', async () => {
    const { state, checker, pay } = world();
    const atOnce: ToolMiddleware = { name: 'at-once', onToolCall: () => allow() };
    const agent = Agent.create({
      provider: callsOnce('pay'),
      model: 'm',
      permissionChecker: checker,
    } as never)
      .toolMiddleware(atOnce)
      .tool(pay())
      .build();
    await agent.run({ message: 'go' });
    expect(state.paid).toHaveLength(1);
    expect(state.asked).toHaveLength(1);
  });
});

describe('a call resumed after a person answered', () => {
  const approve = async (agent: Built) => {
    const paused = await agent.run({ message: 'go' });
    if (!isPaused(paused)) throw new Error('expected a pause');
    return () =>
      agent.resume(
        JSON.parse(JSON.stringify(paused.checkpoint)),
        checkInApproved({ request: pausedRequest(paused), by: 'manager' }),
      );
  };

  it('a check-in: does not run when the permission is taken back while the credential is fetched', async () => {
    const { state, checker, credentials, pay } = world();
    const agent = Agent.create({
      provider: callsOnce('pay'),
      model: 'm',
      permissionChecker: checker,
      credentials,
    } as never)
      .tool(pay({ ...BANK, checkIn: 'always' }))
      .build();
    const resume = await approve(agent);
    state.during.credential = DENIED;
    await resume();
    expect(state.paid).toEqual([]);
    expect(toldTheModel(agent)).toBe('[permission denied: taken back]');
  });

  it('an ask: does not run when the permission is taken back while a before-tool rule waits', async () => {
    const { state, checker, slowRule, pay } = world();
    const asks: ToolMiddleware = {
      name: 'asks',
      onToolCall: () => ask({ question: 'Pay?' }),
    };
    const agent = Agent.create({
      provider: callsOnce('pay'),
      model: 'm',
      permissionChecker: checker,
    } as never)
      .toolMiddleware(asks, slowRule)
      .tool(pay())
      .build();
    const resume = await approve(agent);
    state.during.rule = DENIED;
    await resume();
    expect(state.paid).toEqual([]);
    expect(toldTheModel(agent)).toBe('[permission denied: taken back]');
  });

  it('ends the run when the checker now halts it', async () => {
    const { state, checker, credentials, pay } = world();
    const agent = Agent.create({
      provider: callsOnce('pay'),
      model: 'm',
      permissionChecker: checker,
      credentials,
    } as never)
      .tool(pay({ ...BANK, checkIn: 'always' }))
      .build();
    const resume = await approve(agent);
    state.during.credential = { result: 'halt', reason: 'frozen' };
    await expect(resume()).rejects.toBeInstanceOf(PolicyHaltError);
    expect(state.paid).toEqual([]);
  });

  it('runs once when the permission still stands, and asks once more only because it waited', async () => {
    const { state, checker, credentials, pay } = world();
    const agent = Agent.create({
      provider: callsOnce('pay'),
      model: 'm',
      permissionChecker: checker,
      credentials,
    } as never)
      .tool(pay({ ...BANK, checkIn: 'always' }))
      .build();
    const resume = await approve(agent);
    state.asked.length = 0;
    await resume();
    expect(state.paid).toEqual([{ to: 'Ana', amount: 10 }]);
    expect(state.asked).toHaveLength(2);
  });

  it('asks once on the resume when the call waits for nothing', async () => {
    const { state, checker, pay } = world();
    const agent = Agent.create({
      provider: callsOnce('pay'),
      model: 'm',
      permissionChecker: checker,
    } as never)
      .tool(pay({ checkIn: 'always' }))
      .build();
    const resume = await approve(agent);
    state.asked.length = 0;
    await resume();
    expect(state.paid).toHaveLength(1);
    expect(state.asked).toHaveLength(1);
  });
});

describe('a call resumed after a sign-in', () => {
  const signIn = async (ledger?: DecisionLedger) => {
    const made = world();
    const agent = Agent.create({
      provider: callsOnce('pay'),
      model: 'm',
      permissionChecker: made.checker,
      credentials: made.credentials,
      ...(ledger !== undefined && { decisionLedger: ledger }),
    } as never)
      .tool(made.pay(BANK))
      .build();
    made.state.signedIn = false;
    const paused = await agent.run({ message: 'go' });
    if (!isPaused(paused)) throw new Error('expected a pause');
    made.state.signedIn = true;
    return { ...made, agent, resume: () => agent.resume(paused.checkpoint) };
  };

  it('does not run when the permission is taken back while the credential is fetched', async () => {
    const { state, agent, resume } = await signIn();
    state.during.credential = DENIED;
    await resume();
    expect(state.paid).toEqual([]);
    expect(toldTheModel(agent)).toBe('[permission denied: taken back]');
  });

  it('does not run when the permission is taken back while the answer is marked as used', async () => {
    const own = inMemoryDecisionLedger();
    let taken = (): void => undefined;
    const { state, resume } = await signIn({
      ...own,
      spend: async (...record: Parameters<DecisionLedger['spend']>) => {
        const spent = await own.spend(...record);
        taken();
        return spent;
      },
    } as DecisionLedger);
    taken = () => {
      state.verdict = DENIED;
    };
    await resume();
    expect(state.paid).toEqual([]);
  });
});

describe('a call that one tool makes through another', () => {
  it('does not run when the permission is taken back while its credential is fetched', async () => {
    const { state, checker, credentials, pay } = world();
    state.during.credential = DENIED;
    const agent = Agent.create({
      provider: callsOnce('settle'),
      model: 'm',
      permissionChecker: checker,
      credentials,
    } as never)
      .tools([composing, pay(BANK)])
      .build();
    await agent.run({ message: 'go' });
    expect(state.paid).toEqual([]);
    expect(toldTheModel(agent)).toContain('the permission check refused this inner call');
  });

  it('does not run when the permission is taken back while a before-tool rule waits', async () => {
    const { state, checker, pay } = world();
    const slowForPay: ToolMiddleware = {
      name: 'slow-for-pay',
      onToolCall: async ({ toolName }) => {
        if (toolName === 'pay') state.verdict = DENIED;
        return allow();
      },
    };
    const agent = Agent.create({
      provider: callsOnce('settle'),
      model: 'm',
      permissionChecker: checker,
    } as never)
      .toolMiddleware(slowForPay)
      .tools([composing, pay()])
      .build();
    await agent.run({ message: 'go' });
    expect(state.paid).toEqual([]);
  });

  it('is asked about once when it waited for nothing', async () => {
    const { state, checker, pay } = world();
    const agent = Agent.create({
      provider: callsOnce('settle'),
      model: 'm',
      permissionChecker: checker,
    } as never)
      .tools([composing, pay()])
      .build();
    await agent.run({ message: 'go' });
    expect(state.paid).toHaveLength(1);
    expect(state.asked.map((question) => question.target)).toEqual(['settle', 'pay']);
  });
});

describe('a checker that limits how often a tool runs', () => {
  /** Allows `pay` while no payment is in the sequence it is handed. */
  const payOnce: PermissionChecker = {
    name: 'pay-once',
    check: ({ target, sequence }) =>
      target === 'pay' && sequence?.some((call) => call.name === 'pay')
        ? { result: 'deny', rationale: 'one payment only' }
        : { result: 'allow' },
  };

  it.each([
    ['the model’s own call', 'pay', {}],
    ['a call that one tool makes through another', 'settle', {}],
    ['a call resumed after a check-in', 'pay', { checkIn: 'always' }],
  ])('%s is not counted against itself by the second question', async (_name, first, more) => {
    const { state, credentials, pay } = world();
    const agent = Agent.create({
      provider: callsOnce(first),
      model: 'm',
      permissionChecker: payOnce,
      credentials,
    } as never)
      .tools([composing, pay({ ...BANK, ...more })])
      .build();
    const out = await agent.run({ message: 'go' });
    if (isPaused(out))
      await agent.resume(out.checkpoint, checkInApproved({ request: pausedRequest(out), by: 'm' }));
    expect(state.paid).toHaveLength(1);
  });
});
