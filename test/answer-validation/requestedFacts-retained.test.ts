import { describe, expect, it } from 'vitest';
import { Agent, defineTool, describedResult } from '../../src/index.js';
import { assessAnswer, recordRun } from '../../src/observe.js';
import { mock } from '../../src/providers.js';

const answer = '{"tempF":72}';
const measuredAt = '2026-01-02T03:00:00Z';

async function capture(mask?: string, armed = true) {
  const agent = Agent.create({
    model: 'mock',
    provider: mock({
      replies: [{ toolCalls: [{ id: 'reading', name: 'weather', args: {} }] }, answer],
      chunkDelayMs: 0,
    }),
    ...(mask && { redact: { fields: { answerValidation: [mask] } } }),
  })
    .tool(
      defineTool({
        name: 'weather',
        description: 'Read the station temperature.',
        inputSchema: { type: 'object', properties: {} },
        execute: () =>
          describedResult({
            facts: [{ entity: 'station-a', tempF: 72 }],
            provenance: { source: 'station', measuredAt },
          }),
      }),
    )
    .outputSchema({ parse: (value) => value })
    .claims({ tempF: { entity: 'station-a', field: 'tempF' } })
    .answerValidation({
      id: 'station',
      version: '1',
      agentChecks: ['claims'],
      mode: 'enforce',
      requestedFacts: armed
        ? {
            requestId: 'selection-1',
            source: 'user-confirmed',
            items: [
              {
                field: 'tempF',
                origin: 'app',
                tool: 'weather',
                checkId: 'temperature',
                time: { scope: 'morning', checkId: 'observation-time' },
              },
            ],
          }
        : undefined,
      validate(candidate) {
        const { tempF } = candidate as { tempF: number };
        // Same path and disposition, three distinct obligations.
        const check = (id: string, passed: boolean) => ({
          id,
          path: '/tempF',
          ...((id === 'temperature' || (armed && id === 'observation-time')) && {
            comparedWith: { call: 'reading', shows: 'support' as const },
          }),
          disposition: passed ? ('checked-pass' as const) : ('checked-fail' as const),
        });
        return {
          checks: [
            check('temperature', tempF === 72),
            check('observation-time', measuredAt.startsWith('2026-01-02T03:')),
            check('shape', Number.isFinite(tempF)),
          ],
        };
      },
    })
    .build();
  const recorder = recordRun(agent);
  try {
    expect(await agent.run('Read the temperature.')).toBe(answer);
    const live = await agent.assessment();
    expect(live).toBeDefined();
    const stored = JSON.parse(JSON.stringify(recorder.toRecording()));
    return {
      live: live?.standing,
      scope: live?.support?.scope,
      stored,
      saved: assessAnswer(stored).standing,
    };
  } finally {
    recorder.stop();
    await agent.shutdown();
  }
}

describe('requested facts require the retained comparisons', () => {
  it.each([
    'mode',
    'status',
    'candidateDigest',
    'schemaAccepted',
    'checks.0.path',
    'checks.0.comparison.shows',
    'checks.0.comparison.basis',
    'checks.0.disposition',
    'checks.0.id',
    'checks.1.id',
    'checks.3.id',
    'requestedFacts.source',
    'requestedFacts.bindingDigest',
    'requestedFacts.items.0.claimIndex',
    'requestedFacts.items.0.origin',
    'requestedFacts.items.0.time',
    'requestedFacts.items.0.checkIndex',
    'requestedFacts.items.0.timeCheckIndex',
  ])('cannot establish Known when the policy masks %s', async (mask) => {
    const { stored, live, saved } = await capture(mask);
    expect(stored.snapshot.sharedState.answerValidation).toHaveProperty(
      mask,
      expect.stringContaining('REDACTED'),
    );
    expect(live).not.toBe('known');
    expect(saved).not.toBe('known');
    expect(saved).toBe(live);
  });

  it('does not credit time or shape checks as evidence for a reading at the same path', async () => {
    const { stored, scope } = await capture();
    expect(stored.snapshot.sharedState.answerValidation.comparisons.paths).toEqual([
      { checkIndex: 0 },
    ]);
    expect(scope?.fields).toEqual([
      { field: 'tempF', sources: ['application'], checkIndexes: [0] },
    ]);
    expect(assessAnswer(stored).support?.scope).toEqual(scope);
    const masked = await capture('checks.0.supportSource');
    expect(masked.scope).toBeUndefined();
    expect(assessAnswer(masked.stored).support?.scope).toBeUndefined();
  });

  it('leaves an unrelated masked row alone', async () => {
    const { live, saved } = await capture('checks.2.id');
    expect(live).toBe('known');
    expect(saved).toBe(live);
  });

  it('requires a retained comparison path even without a requested list', async () => {
    const { live, saved } = await capture('checks.0.path', false);
    expect(live).not.toBe('known');
    expect(saved).toBe(live);
  });

  it('refuses substituted rows and missing or failed claims on replay', async () => {
    const { stored, live, saved } = await capture();
    expect(live).toBe('known');
    expect(saved).toBe('known');
    const original = stored.snapshot.sharedState.answerValidation;
    expect(original.requestedFacts).toMatchObject({
      status: 'covered',
      items: [{ field: 'tempF', checkIndex: 0, timeCheckIndex: 1, time: 'supported' }],
    });
    expect(original.checks.map((row: { id: string }) => row.id)).toEqual([
      'temperature',
      'observation-time',
      'shape',
      'agent:claims:tempF',
    ]);
    for (const edit of ['redirect', 'swap', 'rename', 'remove-claim', 'fail-claim']) {
      const copy = structuredClone(stored);
      const { checks, requestedFacts } = copy.snapshot.sharedState.answerValidation;
      const item = requestedFacts.items[0];
      if (edit === 'redirect') item.checkIndex = 2;
      if (edit === 'swap') [item.checkIndex, item.timeCheckIndex] = [1, 0];
      if (edit === 'rename') checks[0].id = 'shape-only';
      if (edit === 'remove-claim') checks.pop();
      if (edit === 'fail-claim') checks[3].disposition = 'checked-fail';
      expect(assessAnswer(copy).standing, edit).not.toBe('known');
    }
  });
});
