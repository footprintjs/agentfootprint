/**
 * `.answerReview()` — slice 1 of `docs/design/honesty-review.md`.
 *
 * Pattern: Test-as-specification over a recorded-mock provider (the
 *          `evidence-recovery.test.ts` shape): every model request is kept as
 *          JSON wire values, and an unexpected extra call throws.
 *   - integration: fires / does not fire; the carrier on the request; the
 *                  route; the record; the standing's `review`
 *   - order:       evidence first, then the review; the order hazard
 *   - lifecycle:   pause/resume, crash + `resumeOnError`, continuation
 *   - security:    no fact or reading text in the record
 *   - refusals:    build-time and seed-time
 */

import { describe, expect, it } from 'vitest';

import { buildAgentMessageApiChart } from '../../../../src/core/agent/buildAgentMessageApiChart.js';
import {
  Agent,
  askHuman,
  defineTool,
  isPaused,
  servedAt,
  type AgentBuilder,
} from '../../../../src/index.js';
import { assessAnswer } from '../../../../src/observe.js';
import type { LLMRequest, LLMResponse } from '../../../../src/provider-contract/types.js';

const CARRIER_HEAD = '[AgentFootprint internal answer review';
const EMPTY_FACT =
  '- a lookup came back empty without saying what it searched (from lookup call "c1")';

type ReactMode = 'dynamic' | 'dynamic-grouped' | 'classic';

interface SetupOptions {
  readonly reactMode?: ReactMode;
  /** The lookup's result: `[]` (an unexplained empty result) by default. */
  readonly result?: unknown;
  readonly maxIterations?: number;
  /** `false` builds an unarmed agent. */
  readonly review?: Parameters<AgentBuilder['answerReview']>[0] | false;
  readonly configure?: (builder: AgentBuilder) => AgentBuilder;
}

/** A scripted provider failure at this position — the request crashes. */
const THROW: Partial<LLMResponse> = Object.freeze({});

function setup(replies: readonly Partial<LLMResponse>[], options: SetupOptions = {}) {
  const requests: LLMRequest[] = [];
  const events: Array<{ name: string; payload: Record<string, unknown> }> = [];
  const provider = {
    name: 'recorded-mock',
    complete: async (request: LLMRequest): Promise<LLMResponse> => {
      const reply = replies[requests.length];
      requests.push(JSON.parse(JSON.stringify(request)) as LLMRequest);
      if (reply === undefined) throw new Error('Unexpected additional model call');
      if (reply === THROW) throw new Error('provider down');
      return { content: '', toolCalls: [], usage: { input: 1, output: 1 }, ...reply };
    },
  };
  let builder = Agent.create({
    provider,
    model: 'mock',
    maxIterations: options.maxIterations ?? 8,
    reactMode: options.reactMode ?? 'dynamic',
    recordSystemPrompt: true,
  })
    .system('Answer from the lookup.')
    .tool(
      defineTool({
        name: 'lookup',
        description: 'Look a person up',
        inputSchema: { type: 'object', properties: { id: { type: 'string' } } },
        execute: () => options.result ?? [],
      }),
    )
    .tool(
      defineTool({
        name: 'confirm',
        description: 'Ask the person to confirm',
        inputSchema: { type: 'object', properties: {} },
        execute: () => askHuman({ question: 'Confirm?' }),
      }),
    );
  if (options.review !== false) builder = builder.answerReview(options.review ?? { show: 'facts' });
  if (options.configure !== undefined) builder = options.configure(builder);
  const agent = builder
    .watch({
      id: 'answer-review-record',
      onEmit: (e) => {
        events.push({ name: e.name, payload: (e.payload ?? {}) as Record<string, unknown> });
      },
    })
    .build();
  const routes = () =>
    events
      .filter((e) => e.name === 'agentfootprint.agent.route_decided')
      .map((e) => e.payload.chosen);
  const assessed = () =>
    events.filter((e) => e.name === 'agentfootprint.answer.assessed').map((e) => e.payload.review);
  const state = () => agent.getLastSnapshot()!.sharedState as Record<string, unknown>;
  return { agent, requests, events, routes, assessed, state };
}

const lookup = (id = 'c1'): Partial<LLMResponse> => ({
  toolCalls: [{ id, name: 'lookup', args: { id: 'alice' } }],
});

describe('.answerReview(): when it fires', () => {
  it('no reasons → no call, and the record says why', async () => {
    const { agent, requests, routes, assessed, state } = setup(
      [lookup(), { content: 'Alice is in Paris.' }],
      { result: { name: 'Alice', city: 'Paris' } },
    );
    expect(await agent.run({ message: 'where is alice?' })).toBe('Alice is in Paris.');
    expect(requests).toHaveLength(2);
    expect(routes()).toEqual(['tool-calls', 'final']);
    const record = {
      mode: 'facts',
      fired: false,
      reason: 'no-reasons',
      shownFacts: 0,
      shownClaims: 0,
    };
    expect(state().answerReview).toEqual(record);
    expect(assessed()).toEqual([record]);
    expect(state().evidenceRecovery).toBeUndefined();
  });

  for (const reactMode of ['dynamic', 'dynamic-grouped', 'classic'] as const) {
    it(`shows the recorded facts once, as a request-only system carrier (${reactMode})`, async () => {
      const draft = 'Found it: Alice lives in Paris.';
      const revised = 'The lookup came back empty, so I could not find Alice.';
      const { agent, requests, events, routes, assessed, state } = setup(
        [lookup(), { content: draft }, { content: revised }],
        { reactMode },
      );
      const answer = await agent.run({ message: 'where is alice?' });
      // The draft is never edited: the delivered answer is the model's own
      // revised reply (the answer layer's standing line may follow it).
      expect(answer.startsWith(revised)).toBe(true);
      expect(answer).not.toContain(draft);
      expect(requests).toHaveLength(3);

      const carrier = requests[2]!.systemPrompt!;
      expect(carrier).toContain(CARRIER_HEAD);
      expect(carrier).toContain('Recorded by the host (facts, not your reading):');
      expect(carrier).toContain(EMPTY_FACT);
      expect(carrier).toContain(JSON.stringify(draft));
      expect(carrier).not.toContain('Your readings');
      expect(requests[1]!.systemPrompt).not.toContain(CARRIER_HEAD);
      // History is unchanged: the draft rides only the carrier.
      expect(requests[2]!.messages).toEqual(requests[1]!.messages);
      expect(requests[2]!.tools?.map((t) => t.name).sort()).toEqual(['confirm', 'lookup']);
      expect(JSON.stringify(state().history)).not.toContain(draft);
      expect(JSON.stringify(state().history)).not.toContain(CARRIER_HEAD);

      expect(routes()).toEqual(['tool-calls', 'answer-review', 'final']);
      const record = { mode: 'facts', fired: true, shownFacts: 1, shownClaims: 0 };
      expect(state().answerReview).toEqual(record);
      expect(state().answerReviewSpent).toBe(true);
      expect(assessed()).toEqual([record]);
      const turnEnd = events.find((e) => e.name === 'agentfootprint.agent.turn_end')!;
      expect((turnEnd.payload.answerAssessment as { review?: unknown }).review).toEqual(record);

      // The carrier's kind is recorded as a review — in the served view and on
      // the shared slot.
      const served = servedAt(agent.getLastSnapshot()!, 3)!;
      expect(served.system.text).toBe(carrier);
      expect(served.system.pieces.map((p) => p.source)).toContain('answer-review');
      expect(served.system.pieces.map((p) => p.source)).not.toContain('evidence-recovery');
      expect(state().evidenceRecovery).toMatchObject({ kind: 'answer-review', iteration: 3 });
    });
  }

  it('the latch resets each turn: the next request is reviewed again, without the old carrier', async () => {
    const { agent, requests, routes } = setup([
      lookup(),
      { content: 'Draft one.' },
      { content: 'The lookup came back empty.' },
      lookup('c2'),
      { content: 'Draft two.' },
      { content: 'Still empty.' },
    ]);
    await agent.run({ message: 'where is alice?' });
    await agent.run({ message: 'and bob?', continueFrom: agent.checkpoint() });
    expect(requests).toHaveLength(6);
    expect(requests[3]!.systemPrompt).not.toContain(CARRIER_HEAD);
    expect(requests[4]!.systemPrompt).not.toContain(CARRIER_HEAD);
    expect(requests[5]!.systemPrompt).toContain(JSON.stringify('Draft two.'));
    expect(requests[5]!.systemPrompt).not.toContain('Draft one.');
    expect(routes()).toEqual([
      'tool-calls',
      'answer-review',
      'final',
      'tool-calls',
      'answer-review',
      'final',
    ]);
  });

  it('one re-ask per turn, even when the review turn calls a tool and the reasons remain', async () => {
    const { agent, requests, routes, state } = setup([
      lookup(),
      { content: 'Alice is in Paris.' },
      lookup('c2'),
      { content: 'Both lookups came back empty.' },
    ]);
    await agent.run({ message: 'where is alice?' });
    expect(requests).toHaveLength(4);
    expect(requests[2]!.systemPrompt).toContain(CARRIER_HEAD);
    expect(requests[3]!.systemPrompt).not.toContain(CARRIER_HEAD);
    expect(routes()).toEqual(['tool-calls', 'answer-review', 'tool-calls', 'final']);
    expect(state().answerReview).toEqual({
      mode: 'facts',
      fired: true,
      shownFacts: 1,
      shownClaims: 0,
    });
  });

  it('a natural final answer with no budget left is recorded as no-budget, not stopped-early', async () => {
    const { agent, requests, state } = setup([lookup(), { content: 'Alice is in Paris.' }], {
      maxIterations: 2,
    });
    await agent.run({ message: 'where is alice?' });
    expect(requests).toHaveLength(2);
    expect(state().answerReview).toEqual({
      mode: 'facts',
      fired: false,
      reason: 'no-budget',
      shownFacts: 0,
      shownClaims: 0,
    });
  });

  it('a draft cut short by a limit (the wrap-up) is recorded as stopped-early', async () => {
    const { agent, requests, routes, state } = setup(
      [lookup(), lookup('c2'), { content: 'Alice is in Paris.' }],
      { maxIterations: 2 },
    );
    await agent.run({ message: 'where is alice?' });
    expect(requests).toHaveLength(3);
    expect(routes()).not.toContain('answer-review');
    expect(state().answerReview).toEqual({
      mode: 'facts',
      fired: false,
      reason: 'stopped-early',
      shownFacts: 0,
      shownClaims: 0,
    });
  });
});

describe('.answerReview({ reasons }): only the selected kinds count', () => {
  const failing = (builder: AgentBuilder) =>
    builder.tool(
      defineTool({
        name: 'history',
        description: 'Read the person’s history',
        inputSchema: { type: 'object', properties: {} },
        execute: () => {
          throw new Error('history store unavailable');
        },
      }),
    );
  const both: Partial<LLMResponse> = {
    toolCalls: [
      { id: 'c1', name: 'lookup', args: { id: 'alice' } },
      { id: 'h1', name: 'history', args: {} },
    ],
  };

  it('a record holding only other kinds → no call, recorded as not-selected', async () => {
    const { agent, requests, routes, assessed, state } = setup(
      [lookup(), { content: 'Alice is in Paris.' }],
      { review: { show: 'facts', reasons: ['result-cut', 'placed-unread'] } },
    );
    expect(await agent.run({ message: 'where is alice?' })).toContain('Alice is in Paris.');
    expect(requests).toHaveLength(2);
    expect(routes()).toEqual(['tool-calls', 'final']);
    const record = {
      mode: 'facts',
      fired: false,
      reason: 'not-selected',
      shownFacts: 0,
      shownClaims: 0,
    };
    expect(state().answerReview).toEqual(record);
    expect(assessed()).toEqual([record]);
    expect(state().evidenceRecovery).toBeUndefined();
  });

  it('a selected kind fires the review, and only the selected facts are shown', async () => {
    const { agent, requests, routes, state } = setup(
      [both, { content: 'Alice is in Paris.' }, { content: 'I could not read her history.' }],
      { review: { show: 'facts', reasons: ['call-not-completed'] }, configure: failing },
    );
    await agent.run({ message: 'where is alice?' });
    expect(requests).toHaveLength(3);
    expect(routes()).toEqual(['tool-calls', 'answer-review', 'final']);
    const carrier = requests[2]!.systemPrompt!;
    expect(carrier).toContain(CARRIER_HEAD);
    expect(carrier).toContain('history call "h1"');
    // What would settle it rides on the fact, from the record (`settle.ts`).
    expect(carrier).toContain(
      'history call "h1") — would settle it: the result of the call that did not complete',
    );
    expect(carrier).toContain('your best guess, labelled as a guess');
    expect(carrier).not.toContain(EMPTY_FACT);
    expect(state().answerReview).toEqual({
      mode: 'facts',
      fired: true,
      shownFacts: 1,
      shownClaims: 0,
    });
  });

  it('without the option every kind counts (the same run shows both facts)', async () => {
    const { agent, requests } = setup(
      [both, { content: 'Alice is in Paris.' }, { content: 'Unsure: the lookup was empty.' }],
      { configure: failing },
    );
    await agent.run({ message: 'where is alice?' });
    const carrier = requests[2]!.systemPrompt!;
    expect(carrier).toContain(EMPTY_FACT);
    expect(carrier).toContain('history call "h1"');
  });
});

describe('.answerReview() beside the evidence check', () => {
  const evidence = (posture: 'assist' | 'guard') => (b: AgentBuilder) =>
    b.namesAndNumbersFromEvidence({ posture });

  it('a replaced draft leaves no witness row; the delivered draft files as an unarmed agent does', async () => {
    const draftId = 'DRAFT-ONLY-QZ-735219';
    const draft = `Order ${draftId} shipped on 2024-03-02.`;
    const final = 'The lookup came back empty.';
    const armed = setup([lookup(), { content: draft }, { content: final }], {
      configure: evidence('assist'),
    });
    await armed.agent.run({ message: 'where is alice?' });
    const checked = (events: typeof armed.events) =>
      events
        .filter((e) => e.name === 'agentfootprint.agent.evidence_checked')
        .map((e) => e.payload.action);
    expect(armed.routes()).toEqual(['tool-calls', 'answer-review', 'final']);
    expect(checked(armed.events)).toEqual(['grounded']);
    // The replaced draft is quoted only in the request-only carrier.
    const { evidenceRecovery: _carrier, ...rest } = armed.state();
    expect(armed.requests[2]!.systemPrompt).toContain(draftId);
    expect(JSON.stringify(rest)).not.toContain(draftId);

    // The same final draft on an unarmed agent files the same.
    const unarmed = setup([lookup(), { content: final }], {
      review: false,
      configure: evidence('assist'),
    });
    await unarmed.agent.run({ message: 'where is alice?' });
    expect(checked(unarmed.events)).toEqual(['grounded']);
    // One witness row each, for the delivered draft only — the replaced
    // draft's flagged values are filed nowhere.
    const rows = (state: Record<string, unknown>) =>
      (state.findingsLedger as Array<{ kind: string }>).map((r) => r.kind);
    expect(rows(armed.state())).toEqual(['grounded']);
    expect(rows(unarmed.state())).toEqual(['grounded']);
    expect(armed.state().unsupportedValues).toBeUndefined();
  });

  it('evidence first, then the review', async () => {
    const { agent, requests, routes, state } = setup(
      [
        lookup(),
        { content: 'It happened in 2024.' },
        { content: 'Alice moved recently.' },
        { content: 'The lookup came back empty.' },
      ],
      { configure: evidence('guard') },
    );
    await agent.run({ message: 'where is alice?' });
    expect(requests).toHaveLength(4);
    expect(routes()).toEqual(['tool-calls', 'evidence-recheck', 'answer-review', 'final']);
    expect(requests[2]!.systemPrompt).not.toContain(CARRIER_HEAD);
    expect(requests[3]!.systemPrompt).toContain(JSON.stringify('Alice moved recently.'));
    expect(state().evidenceRevisionSpent).toBe(true);
    expect(state().answerReviewSpent).toBe(true);
  });

  it('the order hazard: when the review fires first, the evidence check keeps its revision', async () => {
    const { agent, requests, routes } = setup(
      [
        lookup(),
        { content: 'Alice moved recently.' },
        { content: 'It happened in 2024.' },
        { content: 'The lookup came back empty.' },
      ],
      { configure: evidence('guard') },
    );
    await agent.run({ message: 'where is alice?' });
    expect(requests).toHaveLength(4);
    expect(routes()).toEqual(['tool-calls', 'answer-review', 'evidence-recheck', 'final']);
    expect(requests[2]!.systemPrompt).toContain(CARRIER_HEAD);
    expect(requests[3]!.systemPrompt).not.toContain(CARRIER_HEAD);
  });
});

describe('.answerReview(): choose', () => {
  it('records the mode choose picked, once per run, from the run context', async () => {
    const seen: Array<{ message: string; runId: string }> = [];
    const { agent, requests, assessed } = setup([lookup(), { content: 'Alice is in Paris.' }], {
      review: {
        show: 'facts',
        choose: (context) => {
          seen.push({ message: context.message, runId: context.runId });
          return 'off';
        },
      },
    });
    await agent.run({ message: 'where is alice?' });
    expect(requests).toHaveLength(2);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.message).toBe('where is alice?');
    expect(typeof seen[0]!.runId).toBe('string');
    // `off` is said: the arm was configured, the run chose off.
    expect(assessed()).toEqual([
      { mode: 'off', fired: false, reason: 'off', shownFacts: 0, shownClaims: 0 },
    ]);
  });

  it.each([
    ['an unknown mode', () => 'loud', /choose returned "loud"/],
    ['a promise', () => Promise.resolve('facts'), /not a promise/],
    ['a mode show did not enable', () => 'facts-and-claims', /does not enable/],
  ])('throws at seed on %s, before any model call', async (_, choose, message) => {
    const { agent, requests } = setup([lookup()], {
      review: { show: 'facts', choose: choose as never },
    });
    await expect(agent.run({ message: 'where is alice?' })).rejects.toThrow(message);
    expect(requests).toHaveLength(0);
  });
});

describe('.answerReview(): the record', () => {
  it('holds names and counts only — no fact, draft or argument text', async () => {
    const { agent, events, state } = setup([
      { toolCalls: [{ id: 'c1', name: 'lookup', args: { id: 'CANARY-ARG' } }] },
      { content: 'CANARY-DRAFT is in Paris.' },
      { content: 'The lookup came back empty.' },
    ]);
    await agent.run({ message: 'where is alice?' });
    const record = state().answerReview as Record<string, unknown>;
    expect(Object.keys(record).sort()).toEqual(['fired', 'mode', 'shownClaims', 'shownFacts']);
    const assessedReviews = events
      .filter((e) => /answer\.assessed|turn_end/.test(e.name))
      .map((e) =>
        JSON.stringify(
          e.payload.review ?? (e.payload.answerAssessment as { review?: unknown })?.review,
        ),
      );
    expect(assessedReviews).toHaveLength(2);
    for (const text of [JSON.stringify(record), ...assessedReviews]) {
      expect(text).not.toMatch(/CANARY|lookup|empty|Paris/);
    }
  });

  it('in-run equals read-after', async () => {
    const { agent, assessed } = setup([
      lookup(),
      { content: 'Alice is in Paris.' },
      { content: 'The lookup came back empty.' },
    ]);
    await agent.run({ message: 'where is alice?' });
    const after = assessAnswer({ snapshot: agent.getLastSnapshot() });
    expect(after.review).toEqual(assessed()[0]);
    expect(after.review).toEqual({ mode: 'facts', fired: true, shownFacts: 1, shownClaims: 0 });
    expect((await agent.assessment())?.review).toEqual(after.review);
  });

  it('an unarmed agent carries no review anywhere', async () => {
    const { agent, events, routes, state, requests } = setup(
      [lookup(), { content: 'Alice is in Paris.' }],
      { review: false },
    );
    await agent.run({ message: 'where is alice?' });
    expect(requests).toHaveLength(2);
    expect(routes()).toEqual(['tool-calls', 'final']);
    for (const key of ['answerReview', 'answerReviewMode', 'answerReviewSpent']) {
      expect(key in state()).toBe(false);
    }
    expect(JSON.stringify(events.map((e) => e.payload))).not.toMatch(/answerReview|"review"/);
    expect(agent.checkpoint()).not.toHaveProperty('answerReview');
  });

  it('facts-and-claims shows the model its own readings, labelled, with the verdict on each', async () => {
    const { agent, requests, state } = setup(
      [
        {
          toolCalls: [
            { id: 'c1', name: 'lookup', args: { id: 'alice', _findings: { basis: 'direct' } } },
          ],
        },
        {
          toolCalls: [
            {
              id: 'c2',
              name: 'lookup',
              args: {
                id: 'alice-2',
                _findings: { basis: 'direct', previous: [{ toolCallId: 'c1', standing: 'open' }] },
              },
            },
          ],
        },
        { content: 'Alice is in Paris.' },
        { content: 'Both lookups came back empty.' },
      ],
      { review: { show: 'facts-and-claims' }, configure: (b) => b.findings() },
    );
    await agent.run({ message: 'where is alice?' });
    expect(requests).toHaveLength(4);
    const carrier = requests[3]!.systemPrompt!;
    expect(carrier).toContain(
      "Your readings of the results (written by you; the library's verdict on each):",
    );
    expect(carrier).toContain('- the lookup result "c1": you read it as open.');
    expect(state().answerReview).toMatchObject({
      mode: 'facts-and-claims',
      fired: true,
      shownClaims: 1,
    });
  });
});

describe('.answerReview(): pause, crash and continuation', () => {
  it('pause/resume keeps the latch, and an unarmed agent refuses the paused request', async () => {
    const first = setup([
      lookup(),
      { content: 'Alice is in Paris.' },
      { toolCalls: [{ id: 'c2', name: 'confirm', args: {} }] },
    ]);
    const paused = await first.agent.run({ message: 'where is alice?' });
    expect(isPaused(paused)).toBe(true);
    if (!isPaused(paused)) throw new Error('expected a pause');
    // A pause keeps the whole paused state: the latch rides it.
    const checkpoint = JSON.parse(JSON.stringify(paused.checkpoint));
    expect(checkpoint.sharedState.answerReviewSpent).toBe(true);

    const unarmed = setup([{ content: 'x' }], { review: false });
    await expect(unarmed.agent.resume(checkpoint, 'yes')).rejects.toThrow(
      /answer review setting used by the paused request/,
    );
    expect(unarmed.requests).toHaveLength(0);

    const resumed = setup([{ content: 'The lookup came back empty.' }]);
    const answer = await resumed.agent.resume(checkpoint, 'yes');
    expect(typeof answer === 'string' && answer.startsWith('The lookup came back empty.')).toBe(
      true,
    );
    expect(resumed.requests).toHaveLength(1);
    expect(resumed.requests[0]!.systemPrompt).not.toContain(CARRIER_HEAD);
    expect(resumed.state().answerReviewSpent).toBe(true);
  });

  it('a crash on the review request keeps the pending carrier under its own field, and a replay serves it', async () => {
    const draft = 'Alice is in Paris.';
    const first = setup([lookup(), { content: draft }]);
    const error = await first.agent.run({ message: 'where is alice?' }).catch((e: unknown) => e);
    const checkpoint = JSON.parse(JSON.stringify((error as { checkpoint: unknown }).checkpoint));
    expect(checkpoint.answerReview).toMatchObject({
      mode: 'facts',
      spent: true,
      shownFacts: 1,
      shownClaims: 0,
    });
    expect(checkpoint.answerReview.pending.instruction).toContain(JSON.stringify(draft));
    // Never as the evidence revision: that would mark the evidence check spent.
    expect(checkpoint).not.toHaveProperty('evidenceRecovery');

    const replay = setup([{ content: 'The lookup came back empty.' }]);
    await replay.agent.resumeOnError(checkpoint);
    expect(replay.requests).toHaveLength(1);
    expect(replay.requests[0]!.systemPrompt).toContain(CARRIER_HEAD);
    expect(replay.requests[0]!.systemPrompt).toContain(JSON.stringify(draft));
    // The record restored with the latch says what was shown.
    expect(replay.state().answerReview).toEqual({
      mode: 'facts',
      fired: true,
      shownFacts: 1,
      shownClaims: 0,
    });
    expect(replay.assessed()).toEqual([
      { mode: 'facts', fired: true, shownFacts: 1, shownClaims: 0 },
    ]);

    // An agent built without the review cannot replay the request it began.
    const unarmed = setup([{ content: 'x' }], { review: false });
    await expect(unarmed.agent.resumeOnError(checkpoint)).rejects.toThrow(
      /answer review setting used by this request/,
    );
    expect(unarmed.requests).toHaveLength(0);
  });

  it('a crash after the review turn used a tool keeps the latch without a stale carrier', async () => {
    const first = setup([lookup(), { content: 'Alice is in Paris.' }, lookup('c2')]);
    const error = await first.agent.run({ message: 'where is alice?' }).catch((e: unknown) => e);
    const checkpoint = JSON.parse(JSON.stringify((error as { checkpoint: unknown }).checkpoint));
    expect(checkpoint.answerReview).toEqual({
      mode: 'facts',
      spent: true,
      shownFacts: 1,
      shownClaims: 0,
    });
    const replay = setup([{ content: 'Both lookups came back empty.' }]);
    await replay.agent.resumeOnError(checkpoint);
    expect(replay.requests).toHaveLength(1);
    expect(replay.requests[0]!.systemPrompt).not.toContain(CARRIER_HEAD);
  });

  it("a replay restores the request's mode and record: a runId-keyed choose runs once per request", async () => {
    const seen: string[] = [];
    // Facts for the first run id it sees, off for any other — a replay has a new run id.
    const choose = ({ runId }: { runId: string }) => {
      seen.push(runId);
      return seen[0] === runId ? ('facts' as const) : ('off' as const);
    };
    const draft = 'Alice is in Paris.';
    const { agent, requests, assessed, state } = setup(
      [lookup(), { content: draft }, THROW, { content: 'The lookup came back empty.' }],
      { review: { show: 'facts', choose } },
    );
    const error = await agent.run({ message: 'where is alice?' }).catch((e: unknown) => e);
    const checkpoint = JSON.parse(JSON.stringify((error as { checkpoint: unknown }).checkpoint));
    expect(checkpoint.answerReview).toMatchObject({ mode: 'facts', spent: true, shownFacts: 1 });

    await agent.resumeOnError(checkpoint);
    expect(seen).toHaveLength(1);
    expect(requests).toHaveLength(4);
    // The restored carrier is served, and the record says the review ran.
    expect(requests[3]!.systemPrompt).toContain(JSON.stringify(draft));
    expect(state().answerReviewMode).toBe('facts');
    expect(state().answerReview).toEqual({
      mode: 'facts',
      fired: true,
      shownFacts: 1,
      shownClaims: 0,
    });
    expect(assessed().at(-1)).toEqual({
      mode: 'facts',
      fired: true,
      shownFacts: 1,
      shownClaims: 0,
    });
  });

  it('a replay before the review ran restores the mode only, and an unarmed agent may replay it', async () => {
    let calls = 0;
    const choose = () => (++calls === 1 ? ('facts' as const) : ('off' as const));
    const { agent, requests, routes } = setup(
      [
        lookup(),
        THROW,
        { content: 'Alice is in Paris.' },
        { content: 'The lookup came back empty.' },
      ],
      { review: { show: 'facts', choose } },
    );
    const error = await agent.run({ message: 'where is alice?' }).catch((e: unknown) => e);
    const checkpoint = JSON.parse(JSON.stringify((error as { checkpoint: unknown }).checkpoint));
    expect(checkpoint.answerReview).toEqual({ mode: 'facts' });

    const unarmed = setup([{ content: 'Alice is in Paris.' }], { review: false });
    await expect(unarmed.agent.resumeOnError(checkpoint)).resolves.toBeDefined();

    await agent.resumeOnError(checkpoint);
    expect(calls).toBe(1);
    expect(requests).toHaveLength(4);
    expect(routes().slice(-2)).toEqual(['answer-review', 'final']);
  });

  it('refuses a replay whose mode this agent does not enable, and a malformed field', async () => {
    const first = setup([lookup(), { content: 'Alice is in Paris.' }], {
      review: { show: 'facts-and-claims' },
      configure: (b) => b.findings(),
    });
    const error = await first.agent.run({ message: 'where is alice?' }).catch((e: unknown) => e);
    const checkpoint = JSON.parse(JSON.stringify((error as { checkpoint: unknown }).checkpoint));
    expect(checkpoint.answerReview.mode).toBe('facts-and-claims');
    const narrower = setup([{ content: 'x' }]);
    await expect(narrower.agent.resumeOnError(checkpoint)).rejects.toThrow(
      /answer review setting used by this request/,
    );
    for (const answerReview of [
      { spent: true },
      { mode: 'off', spent: true, shownFacts: 0, shownClaims: 0 },
      { mode: 'facts', shownFacts: 1 },
      { mode: 'facts', spent: true, shownFacts: -1, shownClaims: 0 },
      { mode: 'facts', spent: true, shownFacts: 1, shownClaims: 0, text: 'x' },
    ]) {
      const replay = setup([{ content: 'x' }]);
      await expect(replay.agent.resumeOnError({ ...checkpoint, answerReview })).rejects.toThrow(
        /checkpoint answerReview must be/,
      );
      expect(replay.requests).toHaveLength(0);
    }
    expect(narrower.requests).toHaveLength(0);
  });

  it('an unarmed agent resumes an armed pause whose review never ran', async () => {
    const first = setup([{ toolCalls: [{ id: 'c1', name: 'confirm', args: {} }] }]);
    const paused = await first.agent.run({ message: 'where is alice?' });
    if (!isPaused(paused)) throw new Error('expected a pause');
    const checkpoint = JSON.parse(JSON.stringify(paused.checkpoint));
    expect(checkpoint.sharedState.answerReviewSpent).toBe(false);
    const unarmed = setup([{ content: 'Confirmed.' }], { review: false });
    expect(await unarmed.agent.resume(checkpoint, 'yes')).toBe('Confirmed.');
    expect(unarmed.agent.checkpoint()).not.toHaveProperty('answerReview');
  });

  it('a new user turn from a checkpoint starts unspent', async () => {
    const first = setup([lookup(), { content: 'Alice is in Paris.' }, { content: 'Empty.' }]);
    await first.agent.run({ message: 'where is alice?' });
    const next = setup([lookup('c9'), { content: 'Bob is in Rome.' }, { content: 'Empty again.' }]);
    await next.agent.run({ message: 'and bob?', continueFrom: first.agent.checkpoint() });
    expect(next.requests).toHaveLength(3);
    expect(next.routes()).toEqual(['tool-calls', 'answer-review', 'final']);
  });
});

describe('.answerReview(): refusals', () => {
  const base = () =>
    Agent.create({ provider: { name: 'p', complete: async () => ({} as never) }, model: 'mock' });

  it('refuses invalid options and a second call', () => {
    expect(() => base().answerReview({ show: 'all' } as never)).toThrow(TypeError);
    expect(() => base().answerReview({ show: 'facts', extra: 1 } as never)).toThrow(
      /unknown option/,
    );
    expect(() => base().answerReview({ show: 'facts' }).answerReview({ show: 'facts' })).toThrow(
      /already configured/,
    );
  });

  it('refuses facts-and-claims without .findings(), typed answers, and the answer layer off', () => {
    expect(() => base().answerReview({ show: 'facts-and-claims' }).build()).toThrow(/findings/);
    expect(() =>
      base().answerReview({ show: 'facts-and-claims' }).findings().build(),
    ).not.toThrow();
    expect(() =>
      base()
        .answerReview({ show: 'facts' })
        .outputSchema({ parse: (v: unknown) => v } as never)
        .build(),
    ).toThrow(/outputSchema/);
    expect(() => base().answerReview({ show: 'facts' }).answerLayer(false).build()).toThrow(
      /answerLayer/,
    );
  });

  it('refuses the message-API chart', () => {
    expect(() =>
      buildAgentMessageApiChart({
        provider: { name: 'p', complete: async () => ({} as never) } as never,
        model: 'mock',
        answerReview: { show: 'facts' },
      } as never),
    ).toThrow(TypeError);
  });
});
