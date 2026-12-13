import { timeWindowsLine } from '../../src/core/agent/arguments/serve.js';
import { describe, expect, it } from 'vitest';
import { Agent, defineTool, isInputPause, type TimeReader } from '../../src/index.js';
import type { LLMRequest, LLMResponse } from '../../src/provider-contract/types.js';

const phrase = 'last 2 hours';
const reader: TimeReader = {
  id: 'sample-period',
  version: '1',
  locale: 'en-US',
  kind: 'rule',
  read: () => ({
    mentions: [{ quote: phrase, parses: [{ relative: { unit: 'hour', count: 2 } }] }],
  }),
};
const route = 'report';
const hint = 'window left out of both the call and _findings.from';

async function run(arm: 'findings' | 'inputs' | 'off', extra?: object, onlyPeriod = false) {
  const requests: LLMRequest[] = [];
  const sent: unknown[] = [];
  const from = onlyPeriod
    ? []
    : [{ argument: 'group', source: 'user', quote: 'East' }, ...(extra ? [extra] : [])];
  const args = {
    ...(!onlyPeriod && { group: 'East' }),
    ...(arm !== 'off' && { _findings: { from, ...(arm === 'findings' && { basis: 'direct' }) } }),
  };
  const agent = Agent.create({
    model: 'fixture',
    provider: {
      name: 'script',
      async complete(req: LLMRequest): Promise<LLMResponse> {
        requests.push(req);
        return {
          content: requests.length === 1 ? '' : 'done',
          toolCalls: requests.length === 1 ? [{ id: 'one', name: route, args }] : [],
          usage: { input: 0, output: 0 },
        };
      },
    },
  })
    .time({ zone: 'UTC', reader })
    .tool(
      defineTool({
        name: route,
        description: 'Read a group over time.',
        inputSchema: {
          type: 'object',
          properties: { group: { type: 'string' }, window: { type: 'string' } },
        },
        askOrAssume: { window: { assume: '1h' } },
        period: { argument: 'window', spelling: 'lookback' },
        execute(value) {
          sent.push(value);
          return 'done';
        },
      }),
    );
  if (arm === 'findings') agent.findings({ answerAsk: 'quote-facts', argumentSources: true });
  if (arm === 'inputs') agent.inputsLayer({ argumentSources: true });
  const runner = agent.build();
  const result = await runner.run({
    message: 'Show East for ' + phrase,
    time: { now: '2026-11-13T20:00:00Z' },
  });
  return { requests, result, sent, line: requests[0]!.messages.map((m) => m.content).join('\n') };
}

describe('omitted periods and declared sources', () => {
  it.each(['findings', 'inputs'] as const)(
    'serves the paired omission under %s and asks on the first call',
    async (arm) => {
      const r = await run(arm);
      expect(r.line).toContain('report is called with window left out');
      expect(r.line).toContain(hint);
      expect(r.line).toContain('Copy the argument name into "argument", never its value');
      expect(r.requests).toHaveLength(1);
      expect(r.sent).toEqual([]);
      expect(isInputPause(r.result)).toBe(true);
    },
  );
  it('can declare no sources when the pending period is the only input', async () => {
    const r = await run('findings', undefined, true);
    expect(r.requests).toHaveLength(1);
    expect(isInputPause(r.result)).toBe(true);
    expect(r.sent).toEqual([]);
  });
  it('leaves the time-only prompt alone', async () => {
    const r = await run('off');
    expect(r.line).toContain('report is called with window left out');
    expect(r.line).not.toContain('_findings');
    expect(isInputPause(r.result)).toBe(true);
  });
  it.each([{ source: 'assumed' }, { source: 'user', quote: phrase }])(
    'never accepts an invented source for a missing argument ($source)',
    async (source) => {
      const r = await run('findings', { argument: 'window', ...source });
      expect(r.sent).toEqual([]);
      expect(r.requests).toHaveLength(2);
      expect(JSON.stringify(r.requests[1]!.messages)).toContain(
        'argument must name a string, number or boolean argument the call carries',
      );
    },
  );
});

it('matches the source capability of each served tool, including unread time', () => {
  const make = (name: string) =>
    defineTool({
      name,
      description: 'Read a group.',
      inputSchema: { type: 'object', properties: { window: { type: 'string' } } },
      askOrAssume: { window: { assume: '1h' } },
      period: { argument: 'window', spelling: 'lookback' },
      execute: () => 'done',
    });
  const tools = [make('first'), make('second')];
  const schemas = tools.map((t) => t.schema);
  const registry = new Map(tools.map((t) => [t.schema.name, t]));
  const windows = {
    now: '2026-11-13T20:00:00Z',
    windows: [],
    pending: [phrase],
    pendingUnread: [phrase],
  };
  const line = timeWindowsLine(schemas, registry, windows, (s) =>
    s.name === 'first' ? { sources: true } : undefined,
  );
  expect(line).toContain('first with ' + hint + ', or second with window left out:');
  expect(line?.match(/_findings\.from/g)).toHaveLength(2);
  expect(line).toContain('Give omitted time arguments no entry');
  const ran = { ...windows, ranUnconfirmed: true };
  expect(timeWindowsLine(schemas, registry, ran, () => ({ sources: true }))).toBe(
    timeWindowsLine(schemas, registry, ran),
  );
});
