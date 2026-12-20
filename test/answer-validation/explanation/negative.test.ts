import { describe, expect, it } from 'vitest';
import {
  Agent,
  AnswerValidationError,
  absent,
  defineTool,
  fromIdentity,
  hostFilled,
} from '../../../src/index.js';
import { mock } from '../../../src/providers.js';
import { recordRun } from '../../../src/observe.js';
import { renderNegativeClaim } from '../../../src/answer-validation/explanation/index.js';

const jsonSchema = {
  type: 'object',
  required: ['negatives'],
  additionalProperties: false,
  properties: {
    negatives: {
      type: 'array',
      items: {
        type: 'object',
        required: ['kind', 'restsOn'],
        additionalProperties: false,
        properties: {
          kind: { type: 'string', enum: ['none', 'not-found', 'complete'] },
          restsOn: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
} as const;

type Read = 'absent' | 'empty' | 'error' | 'row';

async function search(sequence: Read[], unestablished: 'withhold' | 'state-searched') {
  let calls = 0;
  const tool = hostFilled(
    defineTool({
      name: 'incidents',
      description: 'Read open incidents',
      inputSchema: {
        type: 'object',
        required: ['service', 'tenantId'],
        properties: { service: { type: 'string' }, tenantId: { type: 'string' } },
      },
      effects: 'read',
      search: {
        source: { what: 'incident tracker', said: ['incident tracker'] },
        subject: { what: 'incidents', said: ['incidents'] },
        fixed: [{ name: 'status', value: 'open', said: ['open'] }],
        arguments: [
          { name: 'service', role: 'population' },
          { name: 'tenantId', role: 'filter' },
        ],
        complete: 'within-arguments',
        gaps: [{ what: 'email reports', why: 'separate inbox', bears: 'source' }],
      },
      execute() {
        switch (sequence[calls++]) {
          case 'absent':
            return absent({ what: 'open incidents for payments', checked: 'declared' });
          case 'empty':
            return [];
          case 'error':
            throw new Error('private exception');
          case 'row':
            return [{ id: 'INC-38', status: 'open', service: 'payments' }];
        }
      },
    }),
    { tenantId: fromIdentity('tenant') },
  );
  const draft = JSON.stringify({ negatives: [{ kind: 'none', restsOn: ['r1'] }] });
  const agent = Agent.create({
    provider: mock({
      thinkingMs: 0,
      chunkDelayMs: 0,
      replies: [
        ...sequence.map((_, i) => ({
          toolCalls: [{ id: 'read-' + i, name: 'incidents', args: { service: 'payments' } }],
        })),
        draft,
        draft,
      ],
    }),
    model: 'mock',
  })
    .tool(tool)
    .outputSchema({ parse: (value) => value }, { jsonSchema })
    .negativeClaims({ field: 'negatives', tools: ['incidents'], unestablished })
    .build();
  const recording = recordRun(agent);
  try {
    const result = await agent
      .run({
        message: 'Are there open incidents for payments in the tracker?',
        identity: { tenant: 'private tenant', principal: 'reader', conversationId: 'test' },
      })
      .catch((e: unknown) => e);
    expect(calls).toBe(sequence.length);
    const report = agent.answerValidation()!;
    const negatives = agent.answerNegatives()!;
    const content = typeof result === 'string' ? result : undefined;
    const input = { report, negatives, content, index: 0, authorize: () => true };
    const display = renderNegativeClaim(input);
    const { sharedState } = JSON.parse(JSON.stringify(recording.toRecording())).snapshot;
    expect(
      renderNegativeClaim({
        ...input,
        report: sharedState.answerValidation,
        negatives: sharedState.answerNegatives,
      }),
    ).toEqual(display);
    return { result, input, display };
  } finally {
    recording.stop();
    await agent.shutdown();
  }
}

describe('a negative statement and its badge describe the same authorized verdict', () => {
  it('rejects an equal ordinal from a different search occurrence', async () => {
    const a = await search(['absent'], 'withhold');
    const b = await search(['absent'], 'withhold');
    expect(a.display?.badge).toBe('Established');
    expect(b.display?.badge).toBe('Established');
    expect(a.input.negatives.checks[0].results).not.toEqual(b.input.negatives.checks[0].results);
    expect(renderNegativeClaim({ ...a.input, negatives: b.input.negatives })).toBeUndefined();
  });

  it('shows the established scope and limits even though an agent check alone cannot pass validation', async () => {
    const { input, display } = await search(['absent'], 'withhold');
    expect(input.report.status).toBe('unverified');
    expect(input.report.checks[0].reason).toBe('established');
    expect(display?.badge).toBe('Established');
    expect(display?.text).toMatch(
      /found none.*payments.*open.*incident tracker.*not checked.*email reports/u,
    );
    expect(display?.text).not.toContain('private');
  });

  const cases: [Read[], string, string][] = [
    [['empty'], 'undeclared-empty', 'empty list'],
    [['error'], 'citation-unresolved', 'does not identify an admitted recorded search'],
    [['absent', 'error'], 'later-read-failed', 'later attempt to repeat this search failed'],
    [['absent', 'row'], 'contradicted-by-rows', 'recorded rows contradict'],
  ];
  it.each(cases)(
    'withholds both the text and badge for %j under strict handling',
    async (sequence, reason) => {
      const { input, result, display } = await search(sequence, 'withhold');
      expect(result).toBeInstanceOf(AnswerValidationError);
      expect(input.report.checks[0].reason).toBe(reason);
      expect(input.report.delivery).toBe('fallback');
      expect(display).toBeUndefined();
      expect(
        renderNegativeClaim({
          ...input,
          content: JSON.stringify({ negatives: input.negatives.claims }),
        }),
      ).toBeUndefined();
    },
  );

  it.each(cases)(
    'keeps an inconclusive search inconclusive for %j under state-searched',
    async (sequence, reason, detail) => {
      const { input, display } = await search(sequence, 'state-searched');
      const claim = input.negatives.claims[0];
      expect(input.report.checks[0].reason).toBe(reason);
      expect(claim.kind).toBe('none');
      expect(display).toEqual({ badge: 'Not sure', text: claim.statement });
      expect(display?.text).toContain(detail);
      expect(display?.text).not.toMatch(/private|found none|No incidents/);
    },
  );

  it('refuses matching blank or malformed tool identities and missing result identities', async () => {
    const { input } = await search(['absent'], 'withhold');
    for (const masked of [null, '', '  ', '  [REDACTED] ', 123]) {
      for (const field of ['tools', 'results']) {
        const negatives = structuredClone(input.negatives);
        const report = structuredClone(input.report);
        Object.assign(negatives.checks[0], { [field]: [masked] });
        if (field === 'tools') Object.assign(report.checks[0], { tools: [masked] });
        expect(renderNegativeClaim({ ...input, report, negatives })).toBeUndefined();
      }
    }
  });

  it('rejects a stale citation, a handle presented as evidence or a mismatched read on replay', async () => {
    const { input } = await search(['absent'], 'withhold');
    const { negatives } = input;
    const row = negatives.checks[0];
    for (const changed of [
      { staleSince: { turn: 1 } },
      { results: ['r1'] },
      { results: [row.results[0].replace(/\/1$/u, '/2')] },
      { results: [...row.results, ...row.results] },
    ]) {
      const replay = { ...negatives, checks: [{ ...row, ...changed }] };
      expect(renderNegativeClaim({ ...input, negatives: replay })).toBeUndefined();
    }
  });

  it('refuses an altered verdict, substituted scope, unbound answer, or withdrawn permission', async () => {
    const { input } = await search(['absent'], 'withhold');
    const { negatives, report } = input;
    const row = negatives.checks[0];
    const claim = negatives.claims[0];
    for (const changed of [
      { content: input.content + ' ' },
      { index: 1 },
      { negatives: { ...negatives, checks: [{ ...row, results: ['[REDACTED]'] }] } },
      { negatives: { ...negatives, checks: [{ ...row, tools: ['REDACTED'] }] } },
      { report: { ...report, checks: [] } },
      { report: { ...report, checks: [...report.checks, ...report.checks] } },
      { negatives: { ...negatives, checks: [{ ...row, code: 'contradicted-by-rows' }] } },
      { negatives: { ...negatives, claims: [{ ...claim, about: 'different' }] } },
      { negatives: { ...negatives, claims: [{ ...claim, statement: 'No incidents.' }] } },
      { authorize: () => false },
      {
        authorize: () => {
          throw new Error('private access failure');
        },
      },
    ])
      expect(renderNegativeClaim({ ...input, ...changed })).toBeUndefined();
    expect(
      renderNegativeClaim({
        ...input,
        authorize: (entry) =>
          entry.about === 'payments' && entry.statement.includes('email reports'),
      })?.badge,
    ).toBe('Established');
  });
});
