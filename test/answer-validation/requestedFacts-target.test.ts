import { describe, expect, it } from 'vitest';
import {
  Agent,
  allow,
  defineTool,
  describedResult,
  toolFieldVerification,
} from '../../src/index.js';
import { mock } from '../../src/providers.js';
import { assessAnswer, recordRun } from '../../src/observe.js';

const measured = 'tempF:served-measurement@1';
const requested = { field: 'tempF', origin: 'app', checkId: measured } as const;

interface Case {
  argument?: string | null;
  returned?: string | null;
  answer?: string | null;
  rewrite?: boolean;
  retire?: boolean;
  appOnly?: boolean;
  noTarget?: boolean;
  enforce?: boolean;
}

async function run({
  argument = 'Boston',
  returned = 'Boston',
  answer = 'Boston',
  rewrite,
  retire,
  appOnly,
  noTarget,
  enforce,
}: Case) {
  let granted = true;
  const setup = toolFieldVerification({
    task: 'station',
    revision: 'r1',
    fields: [
      { key: 'city', kind: 'text' },
      { key: 'tempF', kind: 'measurement' },
    ],
    source: { mode: 'tool', name: 'weather' },
    projection: 'served',
    ...(!noTarget && { target: { field: 'city', argument: 'location', value: 'Boston' } }),
    allowed: () => granted,
    read(occurrence) {
      if (retire) granted = false;
      return { occurrence, revision: 'r1', values: {} };
    },
  });
  const args = argument === null ? {} : { location: argument };
  const draft = { ...(answer !== null && { city: answer }), tempF: 72, day: 'Monday' };
  const builder = Agent.create({
    model: 'mock',
    provider: mock({
      chunkDelayMs: 0,
      replies: [
        { toolCalls: [{ name: 'weather', id: 'one', args }] },
        { toolCalls: [{ name: 'reference', id: 'other', args: {} }] },
        JSON.stringify(draft),
      ],
    }),
  }).tool(
    defineTool({
      name: 'weather',
      description: 'Station reading',
      inputSchema: { type: 'object', properties: { location: { type: 'string' } } },
      execute: () => ({ ...(returned !== null && { city: returned }), tempF: 72 }),
    }),
  );
  // Give the optional claim detector its own settled facts. It must not
  // make an unrelated reading count as a verified served target.
  builder.tool(
    defineTool({
      name: 'reference',
      description: 'Published daily reference',
      inputSchema: { type: 'object', properties: {} },
      execute: () =>
        describedResult({
          facts: [
            { entity: 'Boston', tempF: 72 },
            { entity: 'calendar', day: 'Monday' },
          ],
          provenance: { source: 'fixture', measuredAt: '2026-12-17T00:00:00Z' },
        }),
    }),
  );
  if (rewrite)
    builder.toolMiddleware({
      name: 'edit-city',
      onToolResult({ result }) {
        if (Object.hasOwn(result as object, 'city'))
          Object.assign(result as object, { city: 'SF' });
        return allow();
      },
    });
  const agent = builder
    .claims({
      tempF: { entity: 'Boston', field: 'tempF' },
      day: { entity: 'calendar', field: 'day' },
    })
    .outputSchema({ parse: (v) => v })
    .answerVerification({
      ...setup,
      base: {
        id: 'request',
        version: '1',
        mode: enforce ? 'enforce' : 'observe',
        agentChecks: ['claims'],
        requestedFacts: {
          source: 'app',
          requestId: 'r1',
          items: [
            ...(!appOnly ? [requested] : []),
            { field: 'day', origin: 'app', checkId: 'calendar' },
          ],
        },
        validate(value) {
          return {
            checks: [
              {
                id: 'calendar',
                path: '/day',
                comparedWith: { call: 'other', shows: 'support' },
                disposition:
                  (value as typeof draft).day === 'Monday' ? 'checked-pass' : 'checked-fail',
              },
            ],
          };
        },
      },
    })
    .build();
  const recorder = recordRun(agent);
  try {
    expect(await agent.run('Report the reading.')).toBe(JSON.stringify(draft));
    const report = agent.answerValidation()!;
    const stored = JSON.parse(JSON.stringify(recorder.toRecording()));
    const saved = assessAnswer(stored);
    const live = await agent.assessment();
    expect(saved.standing).toBe(live?.standing);
    expect(stored.snapshot.sharedState.answerValidation.requestedFacts).toEqual(
      report.requestedFacts,
    );
    expect(report.requestedFacts?.items.at(-1)).toMatchObject({
      field: 'day',
      status: 'supported',
    });
    return { report, facts: report.requestedFacts!, stored, standing: saved.standing };
  } finally {
    recorder.stop();
    await agent.shutdown();
  }
}

describe('the target of an enrolled served reading', () => {
  it.each([
    ['argument', { argument: 'SF' }, 'target-argument', 'checked-fail'],
    ['return', { returned: 'SF' }, 'target-returned', 'checked-fail'],
    ['answer', { answer: 'SF' }, 'target-answer', 'checked-fail'],
    [
      'all wrong',
      { argument: 'SF', returned: 'SF', answer: 'SF' },
      'target-answer',
      'checked-fail',
    ],
    ['missing argument', { argument: null }, 'target-argument', 'unreachable'],
    ['missing return', { returned: null }, 'target-returned', 'unreachable'],
    ['missing answer', { answer: null }, 'target-answer', 'unreachable'],
    ['rewritten result', { rewrite: true }, 'city', 'checked-fail'],
    ['withdrawn grant', { retire: true }, 'target-answer', 'unreachable'],
  ] as const)(
    'cannot credit a matched measurement with a wrong or unavailable %s',
    async (_, scenario, id, disposition) => {
      const { report, facts, standing } = await run(scenario);
      expect(report.checks.find((c) => c.id.startsWith(id + ':'))?.disposition).toBe(disposition);
      expect(report.checks.find((c) => c.id === measured)?.disposition).toBe(
        'retire' in scenario ? 'unreachable' : 'checked-pass',
      );
      expect(standing).toBe('not-sure');
      expect(facts.items[0]).toMatchObject({ field: 'tempF', status: 'unverified' });
      expect(facts.status).toBe('partial');
    },
  );

  it('keeps a matched target through JSON and needs the four retained decisions', async () => {
    const { report, stored, facts, standing } = await run({ enforce: true });
    expect(standing).toBe('known');
    expect(facts.status).toBe('covered');
    expect(JSON.stringify(facts)).not.toContain('Boston');
    const indices = report.checks.flatMap((c, i) => (c.path === '/city' ? [i] : []));
    expect(indices.length).toBe(4);
    for (const i of indices) {
      const edited = structuredClone(stored);
      edited.snapshot.sharedState.answerValidation.checks[i].disposition = 'unreachable';
      expect(assessAnswer(edited).standing).toBe('not-sure');
    }
  });

  it('keeps an unrelated app request independent of a failed target', async () => {
    const { facts, standing } = await run({ argument: 'SF', appOnly: true });
    expect(standing).toBe('not-sure');
    expect(facts.status).toBe('covered');
  });

  it('does not invent a target dependency from other served fields', async () => {
    const { facts, standing } = await run({ answer: 'SF', noTarget: true });
    expect(standing).toBe('not-sure');
    expect(facts.status).toBe('covered');
  });
});
