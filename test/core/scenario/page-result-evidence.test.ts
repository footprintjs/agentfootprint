import { describe, expect, it } from 'vitest';
import {
  Agent,
  allow,
  defineTool,
  deny,
  isPaused,
  pauseHere,
  resumeToolResult,
  type AnswerToolCallsView,
  type LLMMessage,
} from '../../../src/index.js';
import { recordRun } from '../../../src/doors/observe.js';
import { mock } from '../../../src/doors/providers.js';
import type { ToolResultStatus } from '../../../src/doors/skill-graph.js';

type Route = 'direct' | 'page' | 'plain';
const call = (id: string) => ({ id, name: 'read_count', args: { query: 'payments' } });
const done = { content: JSON.stringify({ summary: 'Checked.', negatives: [] }) };

async function exercise(
  route: Route,
  status: ToolResultStatus,
  content: unknown,
  ceiling?: number,
) {
  const envelope = { content, status, effects: [] } as const;
  const seen: unknown[] = [];
  const ledger: AnswerToolCallsView[] = [];
  const agent = Agent.create({
    provider: mock({ replies: [{ toolCalls: [call('r1')] }, done] }),
    model: 'mock',
    checkColumnTypes: 'enforce',
  })
    .tool(
      defineTool({
        name: 'read_count',
        description: 'Read the count from a query.',
        inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
        script: { argument: 'query', language: 'sql' },
        resultColumns: { count: 'number' },
        ...(ceiling !== undefined && { resultCeiling: { maxChars: ceiling } }),
        execute: () => {
          if (route !== 'direct') pauseHere({ view: 'rows' });
          return envelope;
        },
      }),
    )
    .toolMiddleware({
      name: 'observe',
      onToolResult({ result }) {
        seen.push(result);
        return allow();
      },
    })
    .scriptTravelsWithTheAnswer()
    .outputSchema({ parse: (value) => value })
    .answerValidation({
      id: 'inspect',
      version: '1',
      mode: 'observe',
      validate: (_, context) => {
        ledger.push(context.toolCalls);
        return { checks: [{ id: 'observed', disposition: 'checked-pass' }] };
      },
    })
    .build();
  const recorder = recordRun(agent);
  try {
    const start = await agent.run('Read the count.');
    expect(isPaused(start)).toBe(route !== 'direct');
    if (isPaused(start))
      await agent.resume(
        JSON.parse(JSON.stringify(start.checkpoint)),
        route === 'page' ? resumeToolResult(envelope) : content,
      );
    const saved = JSON.parse(JSON.stringify(recorder.toRecording()));
    const state = saved.snapshot.sharedState;
    const result = state.history.find((m: LLMMessage) => m.role === 'tool');
    const scripts = state.findingsLedger.filter((row: { kind: string }) => row.kind === 'script');
    const script = scripts.at(-1);
    expect(script).toMatchObject({ toolCallId: 'r1', outcome: 'returned' });
    if (route !== 'direct') {
      expect(scripts[0]).toMatchObject({ outcome: 'submitted', dispatch: script.dispatch });
      expect(scripts[0]).not.toHaveProperty('resultWithheld');
    }
    const events = (name: string) => saved.events.filter((e: { type: string }) => e.type === name);
    return {
      ledger,
      seen,
      result,
      script,
      refused: events('agentfootprint.tools.result_refused'),
      findings: events('agentfootprint.integrity.context_error'),
      end: events('agentfootprint.stream.tool_end')[0].payload,
    };
  } finally {
    recorder.stop();
  }
}

describe('declared page results and direct returns', () => {
  it.each(['direct', 'page'] as const)(
    '%s keeps oversized pending work unsettled',
    async (route) => {
      const actual = await exercise(route, 'pending', [{ count: '7' }], 4);
      expect(actual.end).toMatchObject({ status: 'invalid', entered: true });
      expect(actual.refused).toMatchObject([{ payload: { declaredStatus: 'pending' } }]);
      expect(actual.findings).toEqual([]);
      expect
        .soft(actual.ledger)
        .toEqual([
          { calls: [{ name: 'read_count', callId: 'r1', outcome: 'error' }], complete: false },
        ]);
      expect(actual.script).toMatchObject({ resultWithheld: 'over-ceiling' });
    },
  );

  it('rejects wrong column types before middleware and keeps the size evidence separate', async () => {
    const direct = await exercise('direct', 'success', [{ count: '7' }]);
    const page = await exercise('page', 'success', [{ count: '7' }]);
    for (const actual of [direct, page]) {
      expect(actual.result).toMatchObject({ outcome: 'failed', reportedStatus: 'invalid' });
      expect(actual.end.status).toBe('invalid');
      expect(actual.seen).toEqual([expect.stringContaining("'count' is declared number")]);
      expect(actual.script).toBeDefined();
      expect(actual.script).not.toHaveProperty('resultWithheld');
      expect(actual.refused).toEqual([]);
      expect(actual.findings).toHaveLength(1);
    }
    expect(page.seen).toEqual(direct.seen);
    expect(page.result.content).toBe(direct.result.content);
  });

  it('keeps valid columns and ordinary unwrapped answers intact', async () => {
    for (const route of ['direct', 'page', 'plain'] as const) {
      const rows = [{ count: route === 'plain' ? '7' : 7 }];
      const actual = await exercise(route, 'success', rows, route === 'plain' ? 4 : undefined);
      expect(actual.seen).toEqual([rows]);
      expect(actual.result.content).toBe(JSON.stringify(rows));
      expect(actual.result).not.toHaveProperty('outcome');
      expect(actual.ledger[0]?.complete).toBe(true);
      expect(actual.refused).toEqual([]);
      expect(actual.findings).toEqual([]);
    }
  });
});

async function declarations(
  route: Route,
  status: ToolResultStatus,
  withhold = false,
  ceiling?: number,
) {
  const reply = { status, content: 'Service payments does not exist.', effects: [] } as const;
  const agent = Agent.create({
    model: 'mock',
    provider: mock({ replies: [{ toolCalls: [call('r1')] }, { toolCalls: [call('r2')] }, done] }),
  })
    .tool(
      defineTool({
        name: 'read_count',
        description: 'Read service counts.',
        inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
        effects: 'read',
        ...(ceiling !== undefined && { resultCeiling: { maxChars: ceiling } }),
        search: {
          source: { what: 'the store', said: ['the store'] },
          subject: { what: 'services', said: ['services'] },
          arguments: [{ name: 'query', role: 'population' }],
          complete: 'within-arguments',
        },
        execute: () => {
          if (route !== 'direct') pauseHere({ view: 'rows' });
          return reply;
        },
      }),
    )
    .toolMiddleware({
      name: 'delivery',
      onToolResult: () => (withhold ? deny('Withheld.') : allow()),
    })
    .outputSchema(
      { parse: (value) => value },
      {
        jsonSchema: {
          type: 'object',
          properties: {
            summary: { type: 'string' },
            negatives: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  kind: { type: 'string', enum: ['none', 'not-found', 'complete'] },
                  about: { type: ['string', 'number'] },
                  restsOn: { type: 'array', items: { type: 'string' } },
                },
                required: ['kind', 'restsOn'],
                additionalProperties: false,
              },
            },
          },
          required: ['summary', 'negatives'],
          additionalProperties: false,
        },
      },
    )
    .negativeClaims({ field: 'negatives', tools: ['read_count'] })
    .build();
  const recorder = recordRun(agent);
  try {
    let result = await agent.run('Check twice.');
    for (let i = 0; i < 2 && route !== 'direct'; i++) {
      if (!isPaused(result)) throw new Error('Expected a page read');
      result = await agent.resume(
        JSON.parse(JSON.stringify(result.checkpoint)),
        route === 'page' ? resumeToolResult(reply) : reply,
      );
    }
    expect(isPaused(result)).toBe(false);
    const saved = JSON.parse(JSON.stringify(recorder.toRecording()));
    const state = saved.snapshot.sharedState;
    const rows = state.answerValidation.checks.filter(
      (c: { reason: string }) => c.reason === 'declaration-overclaimed',
    );
    const tools = state.history.filter((m: LLMMessage) => m.role === 'tool') as LLMMessage[];
    return { rows, tools };
  } finally {
    recorder.stop();
  }
}

describe('original refusal evidence after JSON reopen', () => {
  it.each(['failure', 'invalid', 'pending', 'denied'] as const)(
    'binds both %s declarations to their own occurrences exactly once',
    async (status) => {
      for (const route of ['direct', 'page'] as const) {
        const { rows, tools } = await declarations(route, status);
        expect(tools.map((m) => m.toolCallId)).toEqual(['r1', 'r2']);
        expect(tools[0]?.callOccurrenceKey).toBeDefined();
        expect(tools[0]?.callOccurrenceKey).not.toEqual(tools[1]?.callOccurrenceKey);
        expect(rows, route).toMatchObject(
          tools.map((m, i) => ({
            toolCallId: m.toolCallId,
            iteration: i + 1,
            callOccurrenceKey: m.callOccurrenceKey,
          })),
        );
      }
    },
  );
  it('retains the original pending declarations even when a ceiling replaces both bodies', async () => {
    for (const route of ['direct', 'page'] as const) {
      const { rows, tools } = await declarations(route, 'pending', false, 4);
      expect(rows, route).toMatchObject(
        tools.map((m) => ({ toolCallId: m.toolCallId, callOccurrenceKey: m.callOccurrenceKey })),
      );
      expect(tools.map((m) => m.reportedStatus)).toEqual(['invalid', 'invalid']);
    }
  });
  it('records the declaration before policy withholding without re-serving its text', async () => {
    for (const route of ['direct', 'page'] as const) {
      const { rows, tools } = await declarations(route, 'denied', true);
      expect(
        rows.map((row: { toolCallId: string }) => row.toolCallId),
        route,
      ).toEqual(['r1', 'r2']);
      for (const tool of tools) {
        expect(tool.content).toMatch(/^Withheld\./);
        expect(tool.content).not.toContain('does not exist');
      }
    }
  });
  it('keeps the ordinary policy diagnostic unbound and gives success no refusal', async () => {
    // The existing after-tool chain can flag a status-shaped value in its output.
    // That diagnostic cannot attest either tool occurrence.
    const ordinary = await declarations('plain', 'failure');
    expect(ordinary.rows).toHaveLength(1);
    expect(ordinary.rows[0]).not.toHaveProperty('toolCallId');
    expect(ordinary.rows[0]).not.toHaveProperty('callOccurrenceKey');
    for (const tool of ordinary.tools) expect(tool).not.toHaveProperty('outcome');
    expect((await declarations('page', 'success')).rows).toEqual([]);
  });
});
