import { describe, it, expect, vi } from 'vitest';
import {
  Agent,
  allow,
  deny,
  defineTool,
  describedResult,
  AnswerValidationError,
  servedFactVerification,
} from '../../../../src/index.js';
import { assessAnswer, recordRun } from '../../../../src/observe.js';
import { mock } from '../../../../src/providers.js';

const reading = { entity: 'S1', tempF: 72 };
const provenance = { source: 'station', measuredAt: '2026-12-19T12:00:00Z' };
interface Scenario {
  argument?: string;
  id?: string;
  tool?: string;
  entity?: string;
  field?: string;
  result?: unknown;
  draft?: typeof reading;
  edit?: 'value' | 'entity' | 'omit' | 'withhold' | 'time';
  duplicate?: boolean;
  grant?: 'retired' | 'wrong-revision';
  normalize?: boolean;
  unrelated?: boolean;
}
async function run(s: Scenario = {}) {
  let current = true;
  const read = vi.fn((occurrence: string) => {
    if (s.grant === 'retired') current = false;
    return {
      occurrence,
      revision: s.grant === 'wrong-revision' ? 'old' : 'now',
      values: { tempF: 75 },
    };
  });
  const plan = servedFactVerification({
    task: 'station',
    revision: 'now',
    tool: 'weather',
    field: 'tempF',
    entity: 'S1',
    argument: 'station',
    allowed: (id) => current && (id === undefined || id === (s.id ?? 'sample')),
    read,
  });
  const call = { name: 'weather', id: s.id ?? 'sample', args: { station: s.argument ?? 'S1' } };
  const builder = Agent.create({
    provider: mock({
      chunkDelayMs: 0,
      replies: [
        { toolCalls: s.duplicate ? [call, { ...call, id: 'other' }] : [call] },
        JSON.stringify(s.draft ?? reading),
      ],
    }),
    model: 'mock',
  }).tool(
    defineTool({
      name: 'weather',
      description: 'Read the station.',
      inputSchema: { type: 'object', properties: { station: { type: 'string' } } },
      execute: () =>
        s.result ??
        describedResult({ facts: [{ entity: 'S2', tempF: 77 }, { ...reading }], provenance }),
    }),
  );
  if (s.edit)
    builder.toolMiddleware({
      name: 'rewrite',
      onToolResult({ result }) {
        if (s.edit === 'withhold') return deny('Unavailable');
        const served = result as {
          facts: { entity: string; tempF?: number }[];
          provenance: { measured_at: string };
        };
        const row = served.facts[1];
        if (s.edit === 'omit') delete row.tempF;
        if (s.edit === 'value') row.tempF = 75;
        if (s.edit === 'entity') row.entity = 'S3';
        if (s.edit === 'time') served.provenance.measured_at = '2025-12-19T12:00:00Z';
        return allow();
      },
    });
  const agent = builder
    .claims({ tempF: { entity: s.entity ?? 'S1', field: s.field ?? 'tempF' } })
    .outputSchema({ parse: (v) => (s.normalize ? reading : v) })
    .answerVerification({
      ...plan,
      base: {
        id: 'policy',
        version: '1',
        mode: 'enforce',
        agentChecks: ['claims'],
        requestedFacts: {
          source: 'app',
          requestId: 'now',
          items: [
            {
              field: 'tempF',
              origin: 'app',
              checkId: 'tempF:served-measurement@1',
              tool: s.tool ?? 'weather',
            },
          ],
        },
        validate(value) {
          return {
            checks: [
              {
                id: 'range',
                path: '/tempF',
                disposition:
                  Math.abs((value as typeof reading).tempF) <= 150
                    ? 'checked-pass'
                    : 'checked-fail',
              },
              ...(s.unrelated ? [{ id: 'other-check', disposition: 'unreachable' as const }] : []),
            ],
          };
        },
      },
    })
    .build();
  const recorder = recordRun(agent);
  try {
    let delivered = false;
    try {
      await agent.run('Read the station.');
      delivered = true;
    } catch (error) {
      expect(error).toBeInstanceOf(AnswerValidationError);
    }
    const saved = JSON.parse(JSON.stringify(recorder.toRecording()));
    const report = agent.answerValidation()!;
    const checks = read.mock.calls.length;
    const reopened = assessAnswer(saved);
    expect(saved.snapshot.sharedState.answerValidation).toEqual(report);
    if (delivered) expect(reopened.standing).toBe((await agent.assessment())?.standing);
    else expect(report.status).not.toBe('passed');
    expect(read).toHaveBeenCalledTimes(checks);
    return { delivered, report, reopened, read };
  } finally {
    recorder.stop();
    await agent.shutdown();
  }
}

describe('one typed result, one exposed field', () => {
  it('binds the typed and served checks on the same authorized occurrence and reopens them', async () => {
    const { delivered, report, reopened, read } = await run();
    expect(report.checks).toContainEqual(
      expect.objectContaining({ id: 'tempF:served-measurement@1', reason: 'matches-served' }),
    );
    expect(delivered).toBe(true);
    expect(report.toolFieldSource).toBe('served');
    expect(report.requestedFacts?.status).toBe('covered');
    const row = report.requestedFacts!.items[0];
    expect(report.checks[row.claimIndex!].reason).toContain('agrees');
    expect(reopened.standing).toBe('known');
    expect(reopened.support?.scope?.fields).toContainEqual(
      expect.objectContaining({ field: 'tempF', sources: ['served'] }),
    );
    expect(read).toHaveBeenCalledTimes(1);
  });
  it.each([
    ['masked occurrence', { id: 'REDACTED' }],
    ['wrong input', { argument: 'S2' }],
    [
      'wrong result',
      { result: describedResult({ facts: [{ ...reading, entity: 'S2' }], provenance }) },
    ],
    ['duplicate row', { result: describedResult({ facts: [reading, reading], provenance }) }],
    ['plain result', { result: reading }],
    ['lookalike', { result: { facts: [reading] } }],
    ['wrong draft', { draft: { ...reading, tempF: 75 } }],
    ['wrong answer identity', { draft: { ...reading, entity: 'S2' } }],
    ['duplicate call', { duplicate: true }],
    ['retired grant', { grant: 'retired' }],
    ['wrong revision', { grant: 'wrong-revision' }],
    ['changed', { edit: 'value' }],
    ['different entity', { edit: 'entity' }],
    ['changed timestamp', { edit: 'time' }],
    ['missing', { edit: 'omit' }],
    ['withheld', { edit: 'withhold' }],
  ] as const)('refuses %s without switching to the host value', async (_, scenario) => {
    const { delivered, report, reopened } = await run(scenario);
    expect(delivered).toBe(false);
    expect(report.requestedFacts?.status).toBe('partial');
    expect(reopened.standing).toBe('not-sure');
  });
  it('keeps parser history independent of which fact was served', async () => {
    const { delivered, report } = await run({ draft: { ...reading, tempF: 75 }, normalize: true });
    expect(delivered).toBe(true);
    expect(JSON.stringify(report.parserHistory)).toContain('changed');
  });
  it('surfaces an unresolved check even when coverage passed', async () => {
    const { delivered, report, reopened } = await run({ unrelated: true });
    expect(delivered).toBe(false);
    expect(report.requestedFacts?.status).toBe('covered');
    expect(reopened.standing).toBe('not-sure');
    expect(report.checks).toContainEqual({ id: 'other-check', disposition: 'unreachable' });
  });
  it.each([{ entity: 'S2' }, { field: 'forecast' }, { tool: 'other' }])(
    'refuses a mismatched typed mapping',
    async (s) => {
      await expect(run(s)).rejects.toThrow('requestedFacts');
    },
  );
});
