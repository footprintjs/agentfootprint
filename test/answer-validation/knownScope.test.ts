import { describe, expect, it, vi } from 'vitest';
import { Agent, defineTool, describedResult } from '../../src/index.js';
import { recordRun, assessAnswer } from '../../src/observe.js';
import { mock } from '../../src/llm-providers.js';
import { knownScope } from '../../src/answer-validation/scope/read.js';
import { labelSupport } from '../../src/answer-validation/scope/fields.js';

describe('Known covers exactly the positive comparisons', () => {
  it.each([{}, { rain: 'yes' }, { rain: null }, { rain: 'unknown' }])(
    'shows only the checked field for %j',
    async (extra) => {
      const answer = { tempF: 72, ...extra };
      const validate = vi.fn((candidate: unknown) => ({
        checks: [
          {
            id: 'temperature',
            path: '/tempF',
            comparedWith: { call: 'station-1', shows: 'support' as const },
            disposition:
              (candidate as typeof answer).tempF === 72
                ? ('checked-pass' as const)
                : ('checked-fail' as const),
            reason: 'matches-served',
          },
        ],
      }));
      const agent = Agent.create({
        model: 'local',
        provider: mock({
          replies: [
            { toolCalls: [{ name: 'weather', id: 'station-1', args: {} }] },
            JSON.stringify(answer),
          ],
        }),
      })
        .tool(
          defineTool({
            name: 'weather',
            description: 'Current reading',
            inputSchema: { type: 'object', properties: {} },
            execute: () =>
              describedResult({
                facts: [{ entity: 'SF', tempF: 72, rain: 'yes' }],
                provenance: { source: 'fixture', measuredAt: '2026-12-17T00:00:00Z' },
              }),
          }),
        )
        .outputSchema({ parse: (v) => v })
        .claims({ rain: { entity: 'SF', field: 'rain' } })
        .answerValidation({
          mode: 'enforce',
          id: 'fixture',
          version: 'v1',
          agentChecks: ['claims'],
          validate,
        })
        .build();
      const r = recordRun(agent);
      try {
        expect(await agent.run({ message: 'Temperature and rain?' })).toBe(JSON.stringify(answer));
        const live = await agent.assessment();
        const recording = JSON.parse(JSON.stringify(r.toRecording()));
        const replay = assessAnswer(recording);
        expect(validate).toHaveBeenCalledTimes(1);
        if ('rain' in extra && extra.rain !== 'yes') {
          expect(replay.standing).toBe('not-sure');
          expect(live?.standing).toBe('not-sure');
          expect(replay.support).toBeUndefined();
          return;
        }
        if ('rain' in extra) {
          // The agent row sees agreement, but the host compared only temperature.
          expect(replay.standing).toBe('not-assessed');
          expect(live?.standing).toBe('not-assessed');
          expect(replay.support).toBeUndefined();
          expect(
            knownScope(agent.answerValidation(), agent.answerValidation()!.candidateDigest!).scope
              ?.fields,
          ).toEqual([{ field: 'tempF', sources: ['application'], checkIndexes: [0] }]);
          return;
        }
        expect(replay.standing).toBe('known');
        const scope = replay.support?.scope;
        expect(scope).toEqual(live?.support?.scope);
        expect(scope?.fields).toEqual([
          { field: 'tempF', sources: ['application'], checkIndexes: [0] },
        ]);
        expect(scope?.summary).toBe('Known for tempF under the app’s check.');
        expect(validate).toHaveBeenCalledTimes(1);
        const report = recording.snapshot.sharedState.answerValidation;
        delete report.checks[0].supportSource;
        expect(assessAnswer(recording).standing).toBe('known');
        expect(assessAnswer(recording).support?.scope).toBeUndefined();
      } finally {
        r.stop();
        await agent.shutdown();
      }
    },
  );
  it('omits unusable paths, absent values and non-positive rows', () => {
    const paths = [
      '/notInAnswer',
      '/value',
      '/obj',
      '/nested/item',
      '/bad field',
      '/hidden',
      '/declined',
      '/redacted',
    ];
    const rows = paths.map((path) => ({
      id: 'rule',
      path,
      disposition: 'checked-pass' as const,
      comparison: { basis: 'record', shows: 'support' } as const,
    }));
    const labelled = labelSupport(
      rows,
      {
        value: 0,
        obj: {},
        nested: { item: 1 },
        'bad field': 2,
        hidden: null,
        declined: 'unknown',
        redacted: true,
      },
      undefined,
      undefined,
    );
    const digest = 'sha-256:' + 'a'.repeat(64);
    const report = {
      candidateDigest: digest,
      schemaAccepted: true,
      status: 'passed',
      mode: 'enforce',
      checked: 1,
      failed: 0,
      unreachable: 0,
      checks: labelled,
    };
    expect(knownScope(report, digest).scope?.fields.map((f) => f.field)).toEqual(['value']);
    for (const update of [
      { checked: 'REDACTED' },
      { checked: -1 },
      { checked: 9 },
      { checked: undefined },
      { schemaAccepted: undefined },
      { mode: 'observe' },
      { status: 'failed' },
      { candidateDigest: 'REDACTED' },
    ])
      expect(knownScope({ ...report, ...update }, digest)).toEqual({});
    const check = labelled[1];
    const read = vi.fn(() => '/value');
    for (const row of [
      { ...check, disposition: 'not-applicable' },
      { ...check, id: 'REDACTED' },
      { ...check, id: 'target-returned:served', supportSource: 'target', reason: 'matches-target' },
      { ...check, id: 'agent:claims:c' },
      { ...check, supportSource: 'served' },
      { ...check, path: '[REDACTED]' },
      Object.defineProperty({ ...check }, 'path', { get: read }),
      Object.defineProperty({ ...check }, 'comparison', { get: read }),
      { ...check, comparison: Object.defineProperty({ basis: 'record' }, 'shows', { get: read }) },
      { ...check, comparison: undefined },
      { ...check, comparison: { basis: 'record', shows: 'no-disagreement' } },
    ])
      expect(knownScope({ ...report, toolFieldSource: 'served', checks: [row] }, digest)).toEqual(
        {},
      );
    expect(read).not.toHaveBeenCalled();
  });
});
