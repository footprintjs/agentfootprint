/**
 * Security — a saved pause runs its call once.
 *
 * Two of the library's own questions run a call as soon as they are answered, without a decision: a missing
 * detail (`askOrAssume`) and a sign-in (`needs.credential`). An app keeps the pause as plain JSON, so it can
 * resume the same copy twice: a second click, a retry, another server. The call must not run again. The second
 * resume is refused, `'already-answered'`, as it is for a check-in and a rule's ask.
 *
 * What does not use the pause up leaves it open: a wrong answer, a stopped resume, a store that is down, a sign-in
 * that is not done yet. That last one runs nothing and asks again. A permission that refuses the waiting call lets
 * the run go on, so the next tool call of any kind uses the pause up. In a flow of several agents the flow goes on
 * without any such call, and that uses it up, too (`answer-used-once-flows.test.ts`).
 */
import { describe, expect, it, vi } from 'vitest';
import {
  Agent,
  checkInDeclined,
  defineTool,
  isInputPause,
  isPaused,
  Parallel,
  type DecisionLedger,
  type RunnerPauseOutcome,
} from '../../../src/index.js';
import type { LLMMessage, LLMProvider, LLMResponse } from '../../../src/provider-contract/types.js';
import { pausedRequestIdOf } from '../../../src/core/consentRequest.js';

type Call = { id: string; name: string; args: Record<string, unknown> };
type Checkpoint = RunnerPauseOutcome['checkpoint'];
type Paused = RunnerPauseOutcome & {
  awaitingInput?: { requestId: string; question: string; fields: readonly { id: string }[] };
};

const reply = (content: string, toolCalls: readonly Call[] = []): LLMResponse => ({
  content,
  toolCalls,
  usage: { input: 1, output: 1 },
  stopReason: toolCalls.length > 0 ? 'tool_use' : 'stop',
});

/** Pays once, then `done`. */
const paysOnce: LLMProvider = {
  name: 'mock',
  complete: async ({ messages }) =>
    messages.some((m) => m.role === 'tool')
      ? reply('done')
      : reply('', [{ id: 't1', name: 'pay', args: {} }]),
};

interface Setup {
  readonly pay?: () => string;
  readonly ledger?: DecisionLedger;
  readonly provider?: LLMProvider;
}
const agentWith = ({ ledger, provider = paysOnce }: Setup, credentials?: object) =>
  Agent.create({
    provider,
    model: 'mock',
    reactMode: 'dynamic',
    ...(ledger !== undefined && { decisionLedger: ledger }),
    ...credentials,
  }).system('bot');

const accountParameter = {
  type: 'object',
  required: ['account'],
  properties: { account: { type: 'string', enum: ['main', 'savings'] } },
} as const;
const whichAccount = { account: { ask: 'Which account?', choices: ['main', 'savings'] } };
const payTool = (pay: () => string, more: object = {}) =>
  defineTool({ name: 'pay', description: 'Pay the invoice', execute: pay, ...more } as never);

/** The bank's sign-in: not done until the person finished it on the bank's page. */
function bank(signedIn = false) {
  /** `asked` counts how often the bank was asked for a token. `down` is what it fails with. */
  const state: {
    signedIn: boolean;
    asked: number;
    link: string;
    down?: Error;
    onAsk?: () => void;
  } = { signedIn, asked: 0, link: 'https://bank.example/authorize' };
  const credentials = {
    credentials: {
      name: 'vault',
      getCredential: async () => {
        state.asked += 1;
        state.onAsk?.();
        if (state.down !== undefined) throw state.down;
        return state.signedIn
          ? { status: 'issued' as const, credential: { kind: 'bearer', token: 'T' } }
          : {
              status: 'authorization-required' as const,
              authorizationUrl: state.link,
              sessionId: 's1',
            };
      },
    },
  };
  return { state, credentials };
}

interface Kind {
  readonly gate: 'input' | 'credential';
  /** An agent whose `pay` tool must ask first. */
  readonly agent: (setup?: Setup) => ReturnType<ReturnType<typeof agentWith>['build']>;
  readonly answer: (paused: Paused) => unknown;
}

const missingDetail: Kind = {
  gate: 'input',
  agent: ({ pay = () => 'paid', ...setup } = {}) =>
    agentWith(setup)
      .tool(payTool(pay, { inputSchema: accountParameter, askOrAssume: whichAccount }))
      .build(),
  answer: ({ awaitingInput }) => ({
    requestId: awaitingInput!.requestId,
    values: { [awaitingInput!.fields[0]!.id]: 'savings' },
  }),
};

/** The person signs in while the run waits, so each agent here asks once and then gets its token. */
const signIn: Kind = {
  gate: 'credential',
  agent: ({ pay = () => 'paid', ...setup } = {}) => {
    const { credentials } = bank(true);
    let asked = false;
    const issue = credentials.credentials.getCredential;
    credentials.credentials.getCredential = async () => {
      if (asked || resumed) return issue();
      asked = true;
      return bank().credentials.credentials.getCredential();
    };
    return agentWith(setup, credentials)
      .tool(
        payTool(pay, {
          inputSchema: { type: 'object', properties: {} },
          needs: { credential: 'bank' },
        }),
      )
      .build();
  },
  answer: () => undefined,
};
/** Set once a test has its saved pause: from then on the person is signed in, for every agent. */
let resumed = false;

/** What a store gives back: plain JSON, and a new object for every attempt. */
const stored = ({ checkpoint }: Paused): Checkpoint =>
  JSON.parse(JSON.stringify(checkpoint)) as Checkpoint;

async function askedBy(runner: { run(input: { message: string }): Promise<unknown> }) {
  resumed = false;
  const out = await runner.run({ message: 'pay it' });
  if (!isPaused(out)) throw new Error('the run did not ask');
  resumed = true;
  return out as Paused;
}

/** What a resume says when the ledger failed and did not say why. */
const noReason = new Error('The decision ledger failed and gave no reason.');

const refusedAsUsed = (gate: Kind['gate']) => ({
  code: 'ERR_RESUME_DECISION',
  reason: 'already-answered',
  gate,
});

describe.each([
  ['a missing detail', missingDetail],
  ['a sign-in', signIn],
])('a saved pause for %s', (_name, kind) => {
  it('runs its call once: the same agent refuses the second resume', async () => {
    const pay = vi.fn(() => 'paid');
    const agent = kind.agent({ pay });
    const asked = await askedBy(agent);
    expect(await agent.resume(stored(asked), kind.answer(asked) as never)).toContain('done');
    await expect(agent.resume(stored(asked), kind.answer(asked) as never)).rejects.toMatchObject(
      refusedAsUsed(kind.gate),
    );
    expect(pay).toHaveBeenCalledTimes(1);
  });

  it('runs its call once across agents: a server that builds one for every request', async () => {
    const pay = vi.fn(() => 'paid');
    const asked = await askedBy(kind.agent({ pay }));
    const resume = () => kind.agent({ pay }).resume(stored(asked), kind.answer(asked) as never);
    expect(await resume()).toContain('done');
    await expect(resume()).rejects.toMatchObject(refusedAsUsed(kind.gate));
    expect(pay).toHaveBeenCalledTimes(1);
  });

  it('runs its call once when two resumes start together', async () => {
    const pay = vi.fn(() => 'paid');
    const asked = await askedBy(kind.agent({ pay }));
    const both = await Promise.allSettled(
      [1, 2].map(() => kind.agent({ pay }).resume(stored(asked), kind.answer(asked) as never)),
    );
    expect(both.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(both.find(({ status }) => status === 'rejected')).toMatchObject({
      reason: refusedAsUsed(kind.gate),
    });
    expect(pay).toHaveBeenCalledTimes(1);
  });

  it('rejects the second resume of a tolerant Parallel, and merges once', async () => {
    const pay = vi.fn(() => 'paid');
    const merged = vi.fn((outcomes: Record<string, { ok: boolean }>) =>
      Object.values(outcomes)
        .map(({ ok }) => ok)
        .join(' '),
    );
    const run = Parallel.create()
      .branch('pays', kind.agent({ pay }))
      .branch(
        'free',
        agentWith({ provider: { name: 'm', complete: async () => reply('x') } }).build(),
      )
      .mergeOutcomesWithFn(merged)
      .build();
    const asked = await askedBy(run as never);
    expect(await run.resume(stored(asked), kind.answer(asked) as never)).toBe('true true');
    await expect(run.resume(stored(asked), kind.answer(asked) as never)).rejects.toMatchObject(
      refusedAsUsed(kind.gate),
    );
    expect(merged).toHaveBeenCalledTimes(1);
    expect(pay).toHaveBeenCalledTimes(1);
  });

  it('asks the configured ledger, before the call, and stays open while that store is down', async () => {
    const order: string[] = [];
    const pay = vi.fn(() => {
      order.push('pay');
      return 'paid';
    });
    const used = new Set<string>();
    let down = true;
    const ledger: DecisionLedger = {
      spend: async (id) => {
        if (down) throw new Error('store is down');
        order.push('spend');
        return !used.has(id) && used.add(id) !== undefined;
      },
    };
    const agent = kind.agent({ pay, ledger });
    const asked = await askedBy(agent);
    const resume = () => agent.resume(stored(asked), kind.answer(asked) as never);
    await expect(resume()).rejects.toThrow('store is down');
    expect(pay).not.toHaveBeenCalled();
    down = false;
    expect(await resume()).toContain('done');
    expect(order).toEqual(['spend', 'pay']);
    await expect(resume()).rejects.toMatchObject(refusedAsUsed(kind.gate));
    expect([...used]).toEqual([expect.stringMatching(/^[0-9a-f]{64}$/)]);
    expect(pay).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['nothing', undefined, noReason],
    ['null', null, noReason],
    ['a word', 'down', new Error('down')],
    ['an error', new Error('down'), new Error('down')],
  ])('runs nothing when the ledger fails with %s', async (_what, reason, told) => {
    const pay = vi.fn(() => 'paid');
    const ledger: DecisionLedger = { spend: () => Promise.reject(reason) };
    const asked = await askedBy(kind.agent({ pay, ledger }));
    const [tried] = await Promise.allSettled([
      kind.agent({ pay, ledger }).resume(stored(asked), kind.answer(asked) as never),
    ]);
    expect(tried).toEqual({ status: 'rejected', reason: told });
    expect(pay).not.toHaveBeenCalled();
    // Nothing was used: with a ledger that answers, the same pause runs its call.
    expect(await kind.agent({ pay }).resume(stored(asked), kind.answer(asked) as never)).toContain(
      'done',
    );
    expect(pay).toHaveBeenCalledTimes(1);
  });

  it('stays open when the resume was stopped before it used the answer', async () => {
    const pay = vi.fn(() => 'paid');
    const agent = kind.agent({ pay });
    const asked = await askedBy(agent);
    const stopped = agent.resume(
      stored(asked),
      kind.answer(asked) as never,
      {
        env: { signal: AbortSignal.abort(new Error('stopped')) },
      } as never,
    );
    await expect(stopped).rejects.toThrow('stopped');
    expect(pay).not.toHaveBeenCalled();
    expect(await agent.resume(stored(asked), kind.answer(asked) as never)).toContain('done');
    expect(pay).toHaveBeenCalledTimes(1);
  });

  it('still takes an answer to a pause that was saved before this record existed', async () => {
    const pay = vi.fn(() => 'paid');
    const agent = kind.agent({ pay });
    const asked = await askedBy(agent);
    const older = stored(asked);
    expect(older.sharedState).toHaveProperty('pausedRequest');
    delete (older.sharedState as Record<string, unknown>).pausedRequest;
    expect(await agent.resume(older, kind.answer(asked) as never)).toContain('done');
    expect(pay).toHaveBeenCalledTimes(1);
  });

  it('refuses a pause whose record the store damaged: nobody can count it', async () => {
    const pay = vi.fn(() => 'paid');
    const asked = await askedBy(kind.agent({ pay }));
    const damaged = stored(asked);
    const record = (damaged.sharedState as Record<string, { nonce: string }>).pausedRequest!;
    record.nonce = '[REDACTED]';
    const refused = await kind
      .agent({ pay })
      .resume(damaged, kind.answer(asked) as never)
      .then(
        () => undefined,
        (error: unknown) => error as Error,
      );
    expect(refused).toMatchObject({ reason: 'request-not-recorded', gate: kind.gate });
    // A missing detail is asked before its call is in the conversation, so a host records nothing about that call.
    expect(refused!.message.includes('the call recorded')).toBe(kind.gate === 'credential');
    expect(pay).not.toHaveBeenCalled();
  });

  it('keeps the record out of what the person is shown', async () => {
    const { checkpoint, ...shown } = await askedBy(kind.agent());
    const { id, nonce } = (checkpoint.sharedState as Record<string, { id: string; nonce: string }>)
      .pausedRequest!;
    expect(JSON.stringify([shown, checkpoint.pauseData])).not.toMatch(new RegExp(`${id}|${nonce}`));
  });
});

describe('a missing detail', () => {
  it('stays open after a wrong answer', async () => {
    const pay = vi.fn(() => 'paid');
    const agent = missingDetail.agent({ pay });
    const asked = await askedBy(agent);
    const right = missingDetail.answer(asked) as { requestId: string; values: object };
    await expect(
      agent.resume(stored(asked), { ...right, requestId: 'another' } as never),
    ).rejects.toMatchObject({ code: 'ERR_INPUT_REQUEST_INVALID' });
    expect(await agent.resume(stored(asked), right as never)).toContain('done');
    expect(pay).toHaveBeenCalledTimes(1);
  });

  it('asked again is a new question: the first saved copy is used up, the second is open', async () => {
    const pay = vi.fn(() => 'paid');
    const agent = agentWith({})
      .tool(
        payTool(pay, {
          inputSchema: { type: 'object', properties: { amount: { type: 'integer' } } },
          askOrAssume: { amount: { ask: 'How much?' } },
        }),
      )
      .build();
    const values = (asked: Paused, amount: number) =>
      ({
        requestId: asked.awaitingInput!.requestId,
        values: { [asked.awaitingInput!.fields[0]!.id]: amount },
      } as never);
    const first = await askedBy(agent);
    const again = await agent.resume(stored(first), values(first, 2.5));
    if (!isInputPause(again)) throw new Error('2.5 is not an integer: it must ask again');
    const second = again as Paused;

    // The first copy again, now with a value that fits: its question was already answered.
    await expect(agent.resume(stored(first), values(first, 7))).rejects.toMatchObject(
      refusedAsUsed('input'),
    );
    expect(pay).not.toHaveBeenCalled();
    expect(await agent.resume(stored(second), values(second, 7))).toContain('done');
    await expect(agent.resume(stored(second), values(second, 7))).rejects.toMatchObject(
      refusedAsUsed('input'),
    );
    expect(pay).toHaveBeenCalledTimes(1);
  });

  it('is used once by an agent that was rebuilt without the rule that asked', async () => {
    const pay = vi.fn(() => 'paid');
    const asked = await askedBy(missingDetail.agent({ pay }));
    const rebuilt = agentWith({})
      .tool(payTool(pay, { inputSchema: accountParameter }))
      .build();
    const resume = () =>
      rebuilt.resume(stored(asked), missingDetail.answer(asked) as never).catch((e: unknown) => e);
    const first = await resume();
    const ran = pay.mock.calls.length;
    expect(ran).toBeLessThanOrEqual(1);
    expect(first).not.toMatchObject({ reason: 'already-answered' });
    expect(await resume()).toMatchObject(refusedAsUsed('input'));
    expect(pay).toHaveBeenCalledTimes(ran);
  });
});

describe('a sign-in', () => {
  /** `pay` waits for a sign-in; `log` needs none. Replies come in the order given, then `done`. */
  const signInAgent = (replies: readonly Call[][], ledger?: DecisionLedger) => {
    const pay = vi.fn(() => 'paid');
    const log = vi.fn(() => 'logged');
    const { state, credentials } = bank();
    /** Whether the rules still allow the payment. They can change while the person signs in. */
    const rules = { allowPay: true };
    /** What the model read, call by call. */
    const read: LLMMessage[][] = [];
    const provider: LLMProvider = {
      name: 'mock',
      complete: async ({ messages }) => {
        const next = replies[read.push([...messages]) - 1];
        return next === undefined ? reply('done') : reply('', next);
      },
    };
    const agent = agentWith(
      { provider, ...(ledger !== undefined && { ledger }) },
      {
        ...credentials,
        permissionChecker: {
          name: 'rules',
          check: ({ target }: { target?: string }) => ({
            result: target === 'pay' && !rules.allowPay ? 'deny' : 'allow',
          }),
        },
      },
    )
      .tool(
        payTool(pay, {
          inputSchema: { type: 'object', properties: {} },
          needs: { credential: 'bank' },
        }),
      )
      .tool(
        defineTool({
          name: 'log',
          description: 'Write it down',
          inputSchema: accountParameter,
          askOrAssume: whichAccount,
          execute: log,
        } as never),
      )
      .build();
    /** How often each tool ran. */
    const ran = () => ({ pay: pay.mock.calls.length, log: log.mock.calls.length });
    return { agent, pay, log, ran, state, rules, read };
  };
  const callPay: Call = { id: 'p1', name: 'pay', args: {} };
  const callLog: Call = { id: 'l1', name: 'log', args: { account: 'main' } };
  const linkOf = ({ checkpoint }: Paused) =>
    (checkpoint.pauseData as { authorization: { authorizationUrl: string } }).authorization
      .authorizationUrl;

  it('that is still not done is asked again: nothing runs, and the model is not called', async () => {
    const { agent, ran, state, read } = signInAgent([[callPay], [callLog]]);
    const first = await askedBy(agent);
    state.link = 'https://bank.example/authorize?again';
    const second = (await agent.resume(stored(first), undefined as never)) as Paused;
    if (!isPaused(second)) throw new Error('nobody signed in: it must ask again');
    // The question as it was asked, with the link that works now.
    const { checkpoint, pausedAt, ...shown } = second;
    const { checkpoint: _, pausedAt: _at, ...shownBefore } = first;
    expect(linkOf(second)).toBe('https://bank.example/authorize?again');
    expect(JSON.stringify(shown).replace('?again', '')).toBe(JSON.stringify(shownBefore));
    expect(pausedAt).toBe(first.pausedAt);
    expect({ ...checkpoint, pauseData: undefined }).toEqual({
      ...first.checkpoint,
      pauseData: undefined,
    });
    expect(ran()).toEqual({ pay: 0, log: 0 });
    expect(read).toHaveLength(1);

    state.signedIn = true;
    expect(await agent.resume(stored(second), undefined as never)).toContain('done');
    for (const copy of [first, second])
      await expect(agent.resume(stored(copy), undefined as never)).rejects.toMatchObject(
        refusedAsUsed('credential'),
      );
    expect(ran()).toEqual({ pay: 1, log: 1 });
  });

  it('that is still not done, resumed by several servers at once: each asks again, and nothing is used', async () => {
    const spend = vi.fn(async () => true);
    const servers = [1, 2, 3].map(() => signInAgent([[callLog]], { spend }));
    const asked = await askedBy(signInAgent([[callPay]], { spend }).agent);
    const all = await Promise.all(
      servers.map(({ agent }) => agent.resume(stored(asked), undefined as never)),
    );
    expect(all.map(isPaused)).toEqual([true, true, true]);
    expect(servers.map(({ ran }) => ran())).toEqual(servers.map(() => ({ pay: 0, log: 0 })));
    expect(spend).not.toHaveBeenCalled();
  });

  it('that cannot be checked rejects, and the pause still waits', async () => {
    const { agent, ran, state, read } = signInAgent([[callPay]]);
    const asked = await askedBy(agent);
    state.down = new Error('the vault is down');
    const refused = await agent.resume(stored(asked), undefined as never).catch((e: unknown) => e);
    expect(refused).toMatchObject({ code: 'ERR_SIGN_IN_NOT_CHECKED' });
    expect(refused).not.toHaveProperty('cause');
    expect((refused as Error).message).not.toContain('the vault is down');
    expect(ran()).toEqual({ pay: 0, log: 0 });
    expect(read).toHaveLength(1);

    state.down = undefined;
    state.signedIn = true;
    expect(await agent.resume(stored(asked), undefined as never)).toContain('done');
    expect(ran()).toEqual({ pay: 1, log: 0 });
  });

  it('that is not done yet, when the caller is gone: the resume is stopped, and nobody is asked', async () => {
    const { agent, state } = signInAgent([[callPay]]);
    const asked = await askedBy(agent);
    const caller = new AbortController();
    state.onAsk = () => caller.abort(new Error('the caller is gone'));
    await expect(
      agent.resume(stored(asked), undefined as never, { env: { signal: caller.signal } } as never),
    ).rejects.toThrow('the caller is gone');
    state.onAsk = undefined;
    state.signedIn = true;
    expect(await agent.resume(stored(asked), undefined as never)).toContain('done');
  });

  describe('answered with a "no"', () => {
    it('is over: the call does not run, the bank is not asked, and the model reads why', async () => {
      const { agent, ran, state, read } = signInAgent([[callPay]]);
      const asked = await askedBy(agent);
      const { asked: before } = state;
      const no = { approved: false, note: 'I use another bank now' };
      expect(await agent.resume(stored(asked), no as never)).toContain('done');
      const told = read[1]!.filter(({ role }) => role === 'tool');
      expect(told).toHaveLength(1);
      expect(told[0]!.content).toContain('declined');
      expect(told[0]!.content).toContain('I use another bank now');

      state.signedIn = true;
      for (const answer of [undefined, no])
        await expect(agent.resume(stored(asked), answer as never)).rejects.toMatchObject(
          refusedAsUsed('credential'),
        );
      expect(state.asked).toBe(before);
      expect(ran()).toEqual({ pay: 0, log: 0 });
    });

    it('takes the decision of checkInDeclined() for this question', async () => {
      const { agent, ran } = signInAgent([[callPay]]);
      const asked = await askedBy(agent);
      const request = { id: pausedRequestIdOf(asked.checkpoint)! };
      const no = checkInDeclined({ request, by: 'sam' });
      expect(await agent.resume(stored(asked), no as never)).toContain('done');
      expect(ran()).toEqual({ pay: 0, log: 0 });
    });

    it('that names another question is refused, and this one stays open', async () => {
      const { agent, ran, state } = signInAgent([[callPay]]);
      const asked = await askedBy(agent);
      const other = { approved: false, requestId: 'f'.repeat(64) };
      await expect(agent.resume(stored(asked), other as never)).rejects.toMatchObject({
        code: 'ERR_RESUME_DECISION',
        reason: 'other-request',
        gate: 'credential',
      });
      state.signedIn = true;
      expect(await agent.resume(stored(asked), undefined as never)).toContain('done');
      expect(ran()).toEqual({ pay: 1, log: 0 });
    });

    it.each([
      ['true', { approved: true, by: 'sam', at: 1 }],
      ['no word at all', {}],
      ['an inherited no', Object.create({ approved: false }) as object],
      ['the word no', 'no'],
    ])('is only a plain `approved: false`: %s asks the bank', async (_what, answer) => {
      const { agent, ran, state } = signInAgent([[callPay]]);
      const asked = await askedBy(agent);
      expect(isPaused(await agent.resume(stored(asked), answer as never))).toBe(true);
      state.signedIn = true;
      expect(await agent.resume(stored(asked), answer as never)).toContain('done');
      expect(ran()).toEqual({ pay: 1, log: 0 });
    });

    it('still closes a pause that was saved before this record existed', async () => {
      const { agent, ran } = signInAgent([[callPay]]);
      const older = stored(await askedBy(agent));
      delete (older.sharedState as Record<string, unknown>).pausedRequest;
      expect(await agent.resume(older, { approved: false } as never)).toContain('done');
      expect(ran()).toEqual({ pay: 0, log: 0 });
    });
  });

  it.each([undefined, { approved: false }])(
    'whose record the store damaged is refused before the bank is asked (%o)',
    async (answer) => {
      const { agent, pay, state } = signInAgent([[callPay]]);
      const damaged = stored(await askedBy(agent));
      (damaged.sharedState as Record<string, { nonce: string }>).pausedRequest!.nonce =
        '[REDACTED]';
      const { asked: before } = state;
      await expect(agent.resume(damaged, answer as never)).rejects.toMatchObject({
        reason: 'request-not-recorded',
        gate: 'credential',
      });
      expect(state.asked).toBe(before);
      expect(pay).not.toHaveBeenCalled();
    },
  );

  describe('whose call a permission refuses', () => {
    it('lets the run go on, and the pause still waits', async () => {
      const { agent, ran, state, rules } = signInAgent([[callPay]]);
      const asked = await askedBy(agent);
      const resume = () => agent.resume(stored(asked), undefined as never);
      state.signedIn = true;
      rules.allowPay = false;
      expect(await resume()).toContain('done');
      expect(await resume()).toContain('done');
      expect(ran()).toEqual({ pay: 0, log: 0 });
      rules.allowPay = true;
      expect(await resume()).toContain('done');
      await expect(resume()).rejects.toMatchObject(refusedAsUsed('credential'));
      expect(ran()).toEqual({ pay: 1, log: 0 });
    });

    it('cannot run the next part twice when the model runs another tool', async () => {
      const { agent, ran, state, rules } = signInAgent([[callPay], [callLog]]);
      const asked = await askedBy(agent);
      const resume = () => agent.resume(stored(asked), undefined as never);
      rules.allowPay = false;
      expect(await resume()).toContain('done');
      expect(ran()).toEqual({ pay: 0, log: 1 });

      // From here no sign-in can continue this pause, so the bank is not asked and nobody is sent there.
      const { asked: before } = state;
      rules.allowPay = true;
      await expect(resume()).rejects.toMatchObject(refusedAsUsed('credential'));
      state.signedIn = true;
      await expect(resume()).rejects.toMatchObject(refusedAsUsed('credential'));
      expect(state.asked).toBe(before);
      expect(ran()).toEqual({ pay: 0, log: 1 });
    });

    it('leaves only the new question open when the model then needs a detail', async () => {
      const { agent, ran, state, rules } = signInAgent([[callPay], [{ ...callLog, args: {} }]]);
      const first = await askedBy(agent);
      rules.allowPay = false;
      const second = (await agent.resume(stored(first), undefined as never)) as Paused;
      if (!isInputPause(second as never)) throw new Error('the account is missing: it must ask');
      rules.allowPay = true;
      state.signedIn = true;
      await expect(agent.resume(stored(first), undefined as never)).rejects.toMatchObject(
        refusedAsUsed('credential'),
      );
      expect(ran()).toEqual({ pay: 0, log: 0 });
      const detail = missingDetail.answer(second) as never;
      expect(await agent.resume(stored(second), detail)).toContain('done');
      expect(ran()).toEqual({ pay: 0, log: 1 });
    });

    it('resumed several times at once: one goes on, the others are refused', async () => {
      const used = new Set<string>();
      const ledger: DecisionLedger = {
        spend: async (id) => !used.has(id) && used.add(id) !== undefined,
      };
      const servers = [1, 2, 3].map(() => signInAgent([[callLog]], ledger));
      for (const { rules } of servers) rules.allowPay = false;
      const asked = await askedBy(signInAgent([[callPay]], ledger).agent);
      const all = await Promise.all(
        servers.map(({ agent }) =>
          agent.resume(stored(asked), undefined as never).catch((e: { code?: string }) => e.code),
        ),
      );
      expect(all.map(String).sort()).toEqual([
        'ERR_RESUME_DECISION',
        'ERR_RESUME_DECISION',
        expect.stringContaining('done'),
      ]);
      expect(servers.reduce((sum, { log }) => sum + log.mock.calls.length, 0)).toBe(1);
    });

    it.each([
      ['is down', new Error('store is down'), new Error('store is down')],
      ['fails without a reason', undefined, noReason],
    ])(
      'with a ledger that %s: no other tool runs, and the pause still waits',
      async (_what, reason, told) => {
        let down = true;
        const used = new Set<string>();
        const ledger: DecisionLedger = {
          spend: async (id) => {
            if (down) throw reason;
            return !used.has(id) && used.add(id) !== undefined;
          },
        };
        const { agent, ran, state, rules } = signInAgent([[callPay], [callLog]], ledger);
        const asked = await askedBy(agent);
        rules.allowPay = false;
        await expect(agent.resume(stored(asked), undefined as never)).rejects.toEqual(told);
        expect(ran()).toEqual({ pay: 0, log: 0 });
        down = false;
        rules.allowPay = true;
        state.signedIn = true;
        expect(await agent.resume(stored(asked), undefined as never)).toContain('done');
        expect(ran()).toEqual({ pay: 1, log: 0 });
      },
    );
  });

  it('after a missing detail of the same call is its own pause: each is used once', async () => {
    const pay = vi.fn(() => 'paid');
    const { state, credentials } = bank();
    // One question per batch: the call is blocked, proposed again, and then waits for the sign-in.
    const provider: LLMProvider = {
      name: 'mock',
      complete: async ({ messages }) => {
        const settled = messages.filter((m) => m.role === 'tool').length;
        return settled < 2
          ? reply('', [{ id: `t${settled}`, name: 'pay', args: {} }])
          : reply('done');
      },
    };
    const agent = agentWith({ provider }, credentials)
      .tool(
        payTool(pay, {
          inputSchema: accountParameter,
          askOrAssume: whichAccount,
          needs: { credential: 'bank' },
        }),
      )
      .build();
    const detail = await askedBy(agent);
    const signingIn = await agent.resume(stored(detail), missingDetail.answer(detail) as never);
    if (!isPaused(signingIn)) throw new Error('the call must wait for the sign-in');
    state.signedIn = true;
    expect(await agent.resume(stored(signingIn as Paused), undefined as never)).toContain('done');

    await expect(
      agent.resume(stored(detail), missingDetail.answer(detail) as never),
    ).rejects.toMatchObject(refusedAsUsed('input'));
    await expect(
      agent.resume(stored(signingIn as Paused), undefined as never),
    ).rejects.toMatchObject(refusedAsUsed('credential'));
    expect(pay).toHaveBeenCalledTimes(1);
  });
});
