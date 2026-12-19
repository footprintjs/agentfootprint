import { describe, expect, it } from 'vitest';
import { Agent, observationVerification } from '../../../../src/index.js';
import { mock } from '../../../../src/providers.js';
import { asOfMs, primary, revision, temperature } from './run.js';

const plan = observationVerification({
  revision,
  task: 'weather',
  allowed: () => true,
  read: () => primary,
  fields: [{ ...temperature, freshness: { asOfMs, maxAgeMs: 300_000 } }],
});
const measurement = 'tempF:observation@1';
const age = 'age.tempF:freshness@1';
const item = {
  field: 'tempF',
  origin: 'app' as const,
  checkId: measurement,
  tool: temperature.tool,
  time: { scope: 'noon', checkId: age },
};
function build(override: unknown = {}, subject = 'S1', field = 'tempF') {
  return Agent.create({ model: 'mock', provider: mock({ reply: 'unused' }) })
    .outputSchema({ parse: (v) => v })
    .claims({ tempF: { entity: subject, field } })
    .answerVerification({
      ...plan,
      base: {
        id: 'range',
        version: '1',
        mode: 'enforce',
        agentChecks: ['claims'],
        requestedFacts: {
          source: 'app',
          requestId: revision,
          items: [JSON.parse(JSON.stringify({ ...item, ...(override as object) }))],
        },
        validate: () => ({ checks: [] }),
      },
    })
    .build();
}

describe('one role per requested field', () => {
  it.each([
    { tool: 'other' },
    { tool: undefined },
    { time: { ...item.time, scope: 'tomorrow' } },
    { time: { ...item.time, checkId: 'other' } },
    { checkId: age, time: { ...item.time, checkId: measurement } },
    { checkId: 'other' },
  ])('refuses a mismatch %#', (override) => {
    expect(() => build(override)).toThrow('requestedFacts');
  });
  it('checks both subject and column', () => {
    expect(() => build({}, 'S2')).toThrow('requestedFacts');
    expect(() => build({}, 'S1', 'other')).toThrow('requestedFacts');
  });
  it('keeps the enrolled routes and authorizer intact', () => {
    expect(Object.isFrozen(plan.obligations)).toBe(true);
    expect(() =>
      Agent.create({ model: 'mock', provider: mock({ reply: 'unused' }) })
        .outputSchema({ parse: (v) => v })
        .answerVerification({ ...plan, read: () => undefined })
        .build(),
    ).toThrow('cannot be changed');
  });
});
