import { describe, expect, it } from 'vitest';
import { eventShapes } from '../../auditShapes.js';

// Exercise the assembled facade: a missing or overwritten event group must fail here.
describe('event groups retain their audit boundaries', () => {
  const shapes = eventShapes(() => false);
  it.each([
    [
      'agentfootprint.tools.absent',
      { toolName: 'tool', lookedFor: 'private' },
      { toolName: 'tool', lookedFor: '[7 chars]' },
    ],
    ['agentfootprint.map.parked', { unknown: 'private' }, { unknown: '[7 chars]' }],
    ['agentfootprint.composition.enter', { unknown: 'private' }, { unknown: '[7 chars]' }],
    [
      'agentfootprint.stream.token',
      { iteration: 1, tokenIndex: 2, content: 'private' },
      { iteration: 1, tokenIndex: 2, content: '[7 chars]' },
    ],
    ['agentfootprint.memory.strategy_applied', { unknown: 'private' }, { unknown: '[7 chars]' }],
    [
      'agentfootprint.skill.activated',
      { skillId: 'skill', reason: 'manual', injectedTools: ['tool'] },
      { skillId: 'skill', reason: 'manual', injectedTools: ['tool'] },
    ],
    ['agentfootprint.cost.tick', { unknown: 'private' }, { unknown: '[7 chars]' }],
  ] as const)('%s bounds unknown and content values', (event, payload, expected) => {
    expect(shapes[event](payload)).toEqual(expected);
  });

  it('retains the host opt-out in the run configuration audit', () => {
    const manifest = shapes['agentfootprint.agent.run_configured'];
    expect(manifest({ artifacts: { placement: true, autoPresent: false } })).toEqual({
      artifacts: { placement: true, autoPresent: false },
    });
    expect(manifest({ artifacts: { placement: true } })).toEqual({
      artifacts: { placement: true },
    });
  });

  it('keeps the scope decision and occurrence while bounding every interval and the displayed line', () => {
    const evidence = shapes['agentfootprint.agent.evidence_checked'];
    const ordinary = {
      iteration: 2,
      posture: 'guard',
      candidates: 0,
      lookedUp: 0,
      unsupported: [],
      action: 'flagged',
      afterRevision: true,
    };
    expect(evidence(ordinary)).toStrictEqual(ordinary);
    const decision = {
      id: 'reading',
      toolCallId: 'call',
      callOccurrenceKey: [1, 1, 1, 1, 1],
      status: 'overclaim',
      reason: 'read-too-short',
      repair: 'unresolved',
    };
    const range = { from: '2026-01-02T00:00:00Z', to: '2026-01-03T00:00:00Z' };
    const bounded = { from: '[20 chars]', to: '[20 chars]' };
    expect(
      evidence({
        ...ordinary,
        timeClaim: {
          ...decision,
          asked: range,
          read: range,
          held: range,
          claimed: range,
          samples: range,
          line: 'private',
          extra: 'unlisted',
        },
      }),
    ).toStrictEqual({
      ...ordinary,
      timeClaim: {
        ...decision,
        asked: bounded,
        read: bounded,
        held: bounded,
        claimed: bounded,
        samples: bounded,
        line: '[7 chars]',
        extra: '[8 chars]',
      },
    });
    expect(evidence({ timeClaim: { status: 'private', repair: 'other' } })).toEqual({
      timeClaim: { status: '[7 chars]', repair: '[5 chars]' },
    });
  });

  it('retains only the authorized words of a recorded route override', () => {
    const shape = shapes['agentfootprint.agent.route_decided'];
    const provisional = { chosen: 'final', label: 'route-chose-to-finish' };
    const override = { chosen: 'negative-recheck', reasons: ['citation-unresolved', 'stale-turn'] };
    expect(shape({ routeDecisions: { provisional, override } })).toEqual({
      routeDecisions: { provisional, override },
    });
    expect(
      shape({
        routeDecisions: {
          provisional: { ...provisional, label: 'private' },
          override: { ...override, reasons: ['private', 'stale-turn'] },
        },
      }),
    ).toEqual({
      routeDecisions: {
        provisional: { ...provisional, label: '[7 chars]' },
        override: { ...override, reasons: ['[7 chars]', 'stale-turn'] },
      },
    });
  });

  it('retains the human approval and later policy verdict as separate bounded facts', () => {
    const order = { toolCallId: 'sample-1', iteration: 2 };
    const middleware = shapes['agentfootprint.middleware.decision'];
    const permission = shapes['agentfootprint.permission.check'];
    expect(
      middleware({ ...order, outcome: 'allow', personApproved: true, why: 'details' }),
    ).toEqual({ ...order, outcome: 'allow', personApproved: true, why: '[7 chars]' });
    expect(middleware({ ...order, outcome: 'refused', phase: 'resume', why: 'details' })).toEqual({
      ...order,
      outcome: 'refused',
      phase: 'resume',
      why: '[7 chars]',
    });
    expect(permission({ ...order, result: 'deny', phase: 'resume', rationale: 'details' })).toEqual(
      {
        ...order,
        result: 'deny',
        phase: 'resume',
        rationale: '[7 chars]',
      },
    );
  });
});
