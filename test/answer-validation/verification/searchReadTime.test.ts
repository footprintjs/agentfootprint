import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Agent,
  AnswerValidationError,
  coverage,
  defineTool,
  isPaused,
  pauseHere,
  toolFieldVerification,
  type DeclaredPeriod,
} from '../../../src/index.js';
import { assessAnswer, recordRun } from '../../../src/observe.js';
import { mock } from '../../../src/providers.js';
import { authority, search } from './searchFixture.js';

const noon = '2026-12-21T12:00:00.000Z';
const held = { from: '2026-12-01T00:00:00Z', to: '2026-12-22T00:00:00Z' };
const requested = { from: '2026-12-21T11:59:30.000Z', to: noon };
const disjoint = { from: '2026-12-21T12:00:15.000Z', to: '2026-12-21T12:00:45.000Z' };
const late = { from: '2026-12-21T11:59:30.050Z', to: '2026-12-21T12:00:00.050Z' };
const point = (at: string) => ({ from: at, to: at });
const yesterday = point('2026-12-20T11:59:30.000Z');
const asked = { window: '30s' };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(noon));
});
afterEach(() => {
  vi.useRealTimers();
});

async function verify(
  queried: DeclaredPeriod['queried'],
  answer: boolean | number,
  options: { served?: boolean; time?: boolean; pause?: boolean; held?: DeclaredPeriod['held'] },
) {
  const { served, time, pause } = options;
  const key = typeof answer === 'boolean' ? 'restarted' : 'restarts';
  const body = { [key]: answer };
  const reply = { content: JSON.stringify(body) };
  const wait = { toolCalls: [{ name: 'ask', id: 'wait', args: {} }] };
  const args = {
    ...asked,
    _findings: { from: [{ argument: 'window', source: 'user', quote: 'the last 30s' }] },
  };
  const builder = Agent.create({
    model: 'offline',
    provider: mock({
      thinkingMs: 0,
      chunkDelayMs: 0,
      replies: [
        { toolCalls: [{ name: 'audit', id: 'one', args }] },
        ...(pause ? [wait] : []),
        reply,
        reply,
      ],
    }),
  }).inputsLayer({ argumentSources: true });
  if (time) builder.time({ zone: 'UTC' });
  if (pause)
    builder.tool(
      defineTool({
        name: 'ask',
        description: 'Wait for approval',
        inputSchema: { type: 'object', properties: {} },
        execute: () => {
          pauseHere({ question: 'Proceed?' });
          return '';
        },
      }),
    );
  const agent = builder
    .tool(
      defineTool({
        name: 'audit',
        description: 'Check for restarts',
        inputSchema: { type: 'object', properties: { window: { type: 'string' } } },
        askOrAssume: { window: { assume: '24h' } },
        period: {
          forms: [{ kind: 'lookback', argument: 'window', signed: false, units: 'smhdw' }],
        },
        search: { ...search, arguments: [{ name: 'window', role: 'period' }] },
        execute: () =>
          coverage(body, { checked: 'declared', period: { queried, held: options.held ?? held } }),
      }),
    )
    .outputSchema({ parse: (value) => value })
    .answerVerification({
      ...toolFieldVerification({
        ...authority,
        ...(served && { projection: 'served' as const }),
        fields: [
          typeof answer === 'boolean'
            ? { key, kind: 'boolean', from: 'search', asked }
            : { key, kind: 'count', from: 'search', asked },
        ],
        read: (occurrence) => ({ occurrence, revision: 'r1', values: served ? {} : body }),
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
  const recorder = recordRun(agent);
  try {
    let delivered = false;
    try {
      const result = await agent.run('Any restarts in the last 30s?');
      expect(isPaused(result)).toBe(!!pause);
      if (isPaused(result)) {
        vi.setSystemTime(new Date('2026-12-21T15:00:00Z'));
        await agent.resume(JSON.parse(JSON.stringify(result.checkpoint)), 'Approved');
      }
      delivered = true;
    } catch (error) {
      if (!(error instanceof AnswerValidationError)) throw error;
    }
    const check = agent.answerValidation()?.checks.find((c) => c.path === '/' + key);
    const saved = JSON.parse(JSON.stringify(recorder.toRecording()));
    const replay = assessAnswer(saved).standing;
    const live = (await agent.assessment())?.standing;
    if (delivered && !pause) expect(replay).toBe(live);
    return { delivered, check, live, replay };
  } finally {
    recorder.stop();
    await agent.shutdown();
  }
}

describe.each([false, true])('read time, served=%s', (served) => {
  describe.each([false, true])('optional time layer=%s', (time) => {
    const options = { served, time };
    for (const answer of [true, false, 0, 3]) {
      it.each([
        ['a disjoint 45s shift', disjoint],
        ['one instant yesterday', yesterday],
      ] as const)(`withholds ${answer} for %s`, async (_, queried) => {
        expect(await verify(queried, answer, options)).toMatchObject({
          delivered: false,
          check: { disposition: 'unreachable', reason: 'search-other' },
          replay: 'not-sure',
        });
      });
      it(`allows ${answer} for an overlapping 50ms clock shift`, async () => {
        expect(await verify(late, answer, options)).toMatchObject({
          delivered: true,
          check: { disposition: 'checked-pass' },
          live: 'known',
        });
      });
    }
    it('can establish a match at the first requested instant', async () => {
      expect(await verify(point(requested.from), true, options)).toMatchObject({
        delivered: true,
        check: { disposition: 'checked-pass' },
        live: time ? 'not-sure' : 'known',
      });
    });
    it('requires the retained part of a late read to intersect the request', async () => {
      const tail = { from: '2026-12-21T12:00:00.010Z', to: late.to };
      expect(await verify(late, true, { ...options, held: tail })).toMatchObject({
        delivered: false,
        check: { disposition: 'unreachable', reason: 'search-other' },
        replay: 'not-sure',
      });
      expect(await verify(late, true, { ...options, held: point(noon) })).toMatchObject({
        delivered: true,
        check: { disposition: 'checked-pass' },
      });
    });
  });
});

it('keeps the dispatch clock for a search restored three hours later', async () => {
  expect(await verify(requested, 3, { pause: true })).toMatchObject({
    delivered: true,
    check: { disposition: 'checked-pass' },
    live: 'known',
  });
});
