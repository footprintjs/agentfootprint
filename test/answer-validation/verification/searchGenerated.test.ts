/**
 * Check every generated search against the independent cell oracle. Also run
 * one example of each outcome, answer and pause order per seed through Agent.
 * To run all 10,000 through Agent: AF_SEARCH_GENERATED_FULL=1 npm test -- searchGenerated
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  Agent,
  AnswerValidationError,
  coverage,
  defineTool,
  isPaused,
  pauseHere,
  toolFieldVerification,
  type ToolSearch,
} from '../../../src/index.js';
import { mock } from '../../../src/providers.js';
import {
  composeSearchCoverage,
  type SearchCall,
} from '../../../src/semantics/coverage/search/compose.js';
import { readTime } from '../../../src/answer-validation/verification/fields/search/readTime.js';
import { searchLimit } from '../../../src/answer-validation/verification/fields/search/relation.js';
import { generatedCases, type GeneratedCase } from './searchGeneratedCases.js';

const now = Date.parse('2026-12-21T12:00:00Z');
// Every case uses the same dispatch instant. A late completion from a timed-out
// run must never reset the clock underneath the next run.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'], now });
});
afterAll(() => {
  vi.useRealTimers();
});

const iso = (hour: number) => new Date(now + hour * 3600000).toISOString();
const period = { argument: 'window', spelling: 'lookback' } as const;
const search: ToolSearch = {
  source: { what: 'audit logs', said: ['audit logs'] },
  subject: { what: 'restarts', said: ['restarts'] },
  complete: 'within-arguments',
  arguments: [
    { name: 'log', role: 'population', whenOmitted: { any: true } },
    { name: 'cluster', role: 'filter', whenOmitted: { any: true } },
    { name: 'window', role: 'period' },
  ],
};

function prepare({ answer, asked, span, gaps, channel }: GeneratedCase) {
  const value = { yes: true, no: false, '0': 0, '3': 3 }[answer];
  const field = {
    ...(typeof value === 'boolean'
      ? { key: 'restarted', kind: 'boolean' as const }
      : { key: 'restarts', kind: 'count' as const }),
    from: 'search' as const,
    asked,
  };
  const body = { [field.key]: value };
  const why = channel === 'notChecked' ? 'timed out' : 'another tool holds it';
  // Mint outside execute so an invalid test declaration fails setup directly.
  const result = coverage(body, {
    checked: 'declared',
    ...(gaps.length && { [channel]: gaps.map((what) => ({ what, why })) }),
    ...(span && {
      period: {
        queried: { from: iso(span[0]), to: iso(span[1]) },
        held: { from: iso(-500), to: iso(1) },
      },
    }),
  });
  return { value, field, body, result };
}

const approved = (c: GeneratedCase) => c.expected === 'complete' || c.expected === 'partial';
const scopeFailure = /^search-(other|incomplete|narrower|wider)$/;

function checkScope(c: GeneratedCase) {
  const { result, field, value } = prepare(c);
  const call: SearchCall = {
    toolName: 'audit',
    toolCallId: 'c1',
    iteration: 1,
    resultId: 'claim-result/ns/run/1',
    handle: 'r1',
    origin: 'local',
    args: c.call,
    dispatchedAt: iso(0),
    period,
    search,
  };
  const composed = composeSearchCoverage(call, result);
  if (composed?.outcome !== 'composed') throw new Error(JSON.stringify(c));
  const [facts] = composed.reading.declared;
  if (!facts?.composed || facts.kind !== 'ledger') throw new Error(JSON.stringify(c));
  const { origin, ...details } = facts.composed;
  const row = {
    toolName: call.toolName,
    iteration: call.iteration,
    kind: facts.kind,
    ...facts.coverage,
    ...details,
    composed: origin,
    period: facts.period,
  };
  const limit = searchLimit(readTime, field, value, row, call);
  if (limit?.reason && !scopeFailure.test(limit.reason))
    throw new Error(JSON.stringify({ c, limit }));
  expect(!limit?.reason, JSON.stringify(c)).toBe(approved(c));
  expect(!!limit?.unplaced, JSON.stringify(c)).toBe(approved(c) && c.gaps.length > 0);
}

const ask = defineTool({
  name: 'ask',
  description: 'Ask a person',
  inputSchema: { type: 'object', properties: {} },
  execute: () => {
    pauseHere({ question: 'Proceed?' });
    return '';
  },
});

async function checkEnforcement(c: GeneratedCase, signal: AbortSignal) {
  const { result, body, field } = prepare(c);
  const ran: string[] = [];
  const lookup = { toolCalls: [{ id: 'c1', name: 'audit', args: c.call }] };
  const question = { toolCalls: [{ id: 'p1', name: 'ask', args: {} }] };
  const steps = c.pause === 'before' ? [question, lookup] : c.pause ? [lookup, question] : [lookup];
  const reply = { content: JSON.stringify(body) };
  const agent = Agent.create({
    model: 'offline',
    provider: mock({ thinkingMs: 0, chunkDelayMs: 0, replies: [...steps, reply, reply, reply] }),
  })
    .tool(
      defineTool({
        name: 'audit',
        description: 'Restart requests',
        inputSchema: {
          type: 'object',
          properties: {
            log: { type: 'array', items: { type: 'string' } },
            cluster: { type: 'string' },
            window: { type: 'string' },
          },
        },
        search,
        askOrAssume: { window: { assume: '2h' } },
        period,
        execute: (_, ctx) => {
          ran.push(ctx.toolCallId);
          return result;
        },
      }),
    )
    .tool(ask)
    .outputSchema({ parse: (v) => v })
    .answerVerification({
      ...toolFieldVerification({
        task: 'restarts',
        revision: 'r1',
        source: { mode: 'tool', name: 'audit' },
        fields: [field],
        allowed: () => true,
        read: (occurrence) =>
          ran.includes(occurrence) ? { occurrence, revision: 'r1', values: body } : undefined,
      }),
      base: {
        id: 'shape',
        version: '1',
        mode: 'enforce',
        validate: () => ({ checks: [{ id: 'object', disposition: 'checked-pass' }] }),
      },
    })
    .answerLayer()
    .build();
  try {
    const where = JSON.stringify(c);
    let delivered = false;
    let pause = '';
    try {
      let out = await agent.run('Any restart?', { signal });
      if (isPaused(out)) {
        pause = ran.length ? 'after' : 'before';
        out = await agent.resume(JSON.parse(JSON.stringify(out.checkpoint)), 'Approved', {
          signal,
        });
      }
      expect(out, where).toBe(reply.content);
      delivered = true;
    } catch (error) {
      if (!(error instanceof AnswerValidationError)) throw error;
    }
    expect(pause, where).toBe(c.pause);
    expect(ran, where).toEqual(['c1']);
    const report = agent.answerValidation();
    expect(report?.searchCoverage?.fields, where).toHaveLength(1);
    const check = report?.checks.find((row) => row.path === '/' + field.key);
    expect(check, where).toMatchObject(
      approved(c)
        ? { disposition: 'checked-pass', reason: 'matches-read' }
        : { disposition: 'unreachable', reason: expect.stringMatching(scopeFailure) },
    );
    expect(delivered, where).toBe(approved(c));
    // Complete search fields can still have independent warnings, such as
    // an assumed argument. Check the gap itself when the tool reports one.
    if (delivered && c.gaps.length) {
      const assessment = await agent.assessment();
      expect(assessment?.standing, where).toBe('not-sure');
      expect(
        assessment?.reasons.map((r) => r.reason),
        where,
      ).toContain('coverage-gap');
    }
  } finally {
    await agent.shutdown();
  }
}

const seeds = [
  {
    seed: 20261221,
    complete: 160,
    partial: 4,
    dispatch: 11,
    incomplete: 2,
    unsupported: 1823,
    sample: 36,
  },
  {
    seed: 1,
    complete: 156,
    partial: 9,
    dispatch: 13,
    incomplete: 4,
    unsupported: 1818,
    sample: 37,
  },
  {
    seed: 2,
    complete: 189,
    partial: 7,
    dispatch: 12,
    incomplete: 5,
    unsupported: 1787,
    sample: 36,
  },
  {
    seed: 3,
    complete: 165,
    partial: 7,
    dispatch: 10,
    incomplete: 1,
    unsupported: 1817,
    sample: 34,
  },
  {
    seed: 20261222,
    complete: 174,
    partial: 11,
    dispatch: 10,
    incomplete: 5,
    unsupported: 1800,
    sample: 36,
  },
];

for (const { seed, sample, ...counts } of seeds) {
  describe(`generated search coverage, seed ${seed}`, () => {
    const cases = generatedCases(seed);
    const examples = new Map<string, GeneratedCase>();
    for (const c of cases) {
      const key = [c.expected, c.answer, c.pause].join('/');
      if (!examples.has(key)) examples.set(key, c);
    }
    const full = process.env.AF_SEARCH_GENERATED_FULL === '1';
    const selected = full ? cases : [...examples.values()];

    it('pins the 2,000 searches, positive controls and conservative holds', () => {
      expect(cases).toHaveLength(2000);
      expect(selected).toHaveLength(full ? 2000 : sample);
      const seen = { complete: 0, partial: 0, dispatch: 0, incomplete: 0, unsupported: 0 };
      for (const c of cases) seen[c.expected]++;
      expect(seen).toEqual(counts);
    });

    for (let i = 0; i < cases.length; i += 100) {
      const batch = cases.slice(i, i + 100);
      it(`checks scope for cases ${i}–${i + batch.length - 1}`, () => {
        for (const c of batch) checkScope(c);
      });
    }

    // Give each Agent its own test deadline and cancel both legs on timeout.
    for (const c of selected) {
      it(`enforces case ${c.index} (${c.answer}, ${c.expected})`, ({ signal }) =>
        checkEnforcement(c, signal));
    }
  });
}
