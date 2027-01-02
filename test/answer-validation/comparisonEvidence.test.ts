import { draftCredit } from '../../src/answer-validation/scope/coverage.js';
import { describe, expect, it, vi } from 'vitest';
import type { AnswerCheck, AnswerToolCallsView } from '../../src/answer-validation/types.js';
import {
  executeAnswerValidation,
  resolveAnswerValidation,
} from '../../src/answer-validation/validate.js';
import { inMemoryArtifacts } from '../../src/artifacts/inMemoryArtifacts.js';

const scope = { conversationId: 'comparison' };
const record = { record: 'private-station', shows: 'support' } as const;
const reading = { temperature: 12 };
const lookup = { name: 'station', outcome: 'ok', callId: 'private-lookup' } as const;
const call = { call: lookup.callId, shows: 'support' } as const;
const parser = { parse: (v: unknown) => v };
const check = { id: 'temperature', path: '/temperature', disposition: 'checked-pass' } as const;
function validate(
  declaration: unknown,
  calls: AnswerToolCallsView = { calls: [lookup], complete: true },
) {
  const config = resolveAnswerValidation({
    id: 'weather',
    version: '1',
    validate: () => ({ checks: [{ ...check, comparedWith: declaration } as AnswerCheck] }),
  });
  return executeAnswerValidation(
    JSON.stringify(reading),
    parser,
    config,
    undefined,
    scope,
    undefined,
    calls,
  );
}

describe('Comparison evidence must be bound before a pass can support a value', () => {
  it.each([call, record])('records only the evidence category for %j', async (declaration) => {
    const { report } = await validate(declaration);
    expect(report.status).toBe('passed');
    expect(report.checks[0].comparison).toEqual({
      basis: 'call' in declaration ? 'call' : 'record',
      shows: 'support',
    });
    expect(JSON.stringify(report)).not.toContain('private-');
    expect(report.comparisons?.paths).toEqual([{ checkIndex: 0 }]);
  });
  it.each([
    { calls: [], complete: true },
    { calls: [lookup], complete: false },
    { calls: [lookup, lookup], complete: true },
    { calls: [{ ...lookup, outcome: 'not-run' }], complete: true },
    { calls: [{ ...lookup, outcome: 'error' }], complete: true },
    { calls: [{ ...lookup, callId: 'other' }], complete: true },
  ] satisfies AnswerToolCallsView[])('refuses an unusable call in ledger %#', async (ledger) => {
    const { report, content } = await validate(call, ledger);
    expect(content).toBeUndefined();
    expect(report.status).toBe('unverified');
    expect(JSON.stringify(report)).not.toContain(lookup.callId);
  });
  it.each([
    { record: ' ' },
    { record: 'station' },
    { ...record, shows: 'verified' },
    { ...call, record: 'station' },
    { ...call, artifact: 'unknown' },
    { ...record, whole: 'true' },
    { ...record, whole: false },
    { ...record, record: 'x'.repeat(257) },
    { ...record, record: '[REDACTED]' },
    { artifact: 'art_aaaaaaaaaaaaaaaaaaaaaa', shows: 'support' },
    { basis: 'field', shows: 'support' },
  ])('rejects malformed or unresolved declarations %#', async (declaration) => {
    const { report, content } = await validate(declaration);
    expect(content).toBeUndefined();
    expect(report).toMatchObject({ status: 'unverified', reason: 'invalid-validator-result' });
  });
  it('does not invoke an accessor to read comparison evidence', async () => {
    const get = vi.fn(() => record.record);
    const { report } = await validate(Object.defineProperty({ ...record }, 'record', { get }));
    expect(report.status).toBe('unverified');
    expect(get).not.toHaveBeenCalled();
  });
  it('binds the exact artifact to this invocation, even for a store shared by both runs', async () => {
    const store = inMemoryArtifacts();
    const kind = 'dataset/rows';
    const { meta } = await store.put(scope, { kind, mediaType: 'application/json', data: reading });
    let resolve = true;
    const policy = resolveAnswerValidation({
      id: 'station',
      version: '1',
      async validate(value, ctx) {
        if (resolve) {
          const result = await ctx.artifacts.resolve(meta.ref, { kind });
          expect(result.ok && result.record.data).toEqual(value);
        }
        return { checks: [{ ...check, comparedWith: { artifact: meta.ref, shows: 'support' } }] };
      },
    });
    const execute = () =>
      executeAnswerValidation(JSON.stringify(reading), parser, policy, store, scope);
    const first = await execute();
    expect(first.report.checks[0].comparison).toEqual({ basis: 'artifact', shows: 'support' });
    expect(first.report.resolvedRefs).toEqual([meta.ref]);
    expect(first.report.status).toBe('passed');
    resolve = false;
    const second = await execute();
    expect(second.report.status).toBe('unverified');
    expect(second.content).toBeUndefined();
  });
});

describe('Complete comparison of a container is explicit and bounded', () => {
  async function compareContainer(
    whole: boolean,
    requiredPaths: string[],
    samples: unknown = [0, 1],
  ) {
    const policy = resolveAnswerValidation({
      id: 'record',
      version: '1',
      ...(requiredPaths.length ? { requiredPaths } : {}),
      validate: () => ({
        checks: [
          {
            ...check,
            path: '/a~1b~0',
            comparedWith: { ...record, ...(whole && { whole: true as const }) },
          },
        ],
      }),
    });
    return executeAnswerValidation(
      JSON.stringify({ 'a/b~': samples }),
      parser,
      policy,
      undefined,
      scope,
    );
  }
  it.each([true, false])(
    'keeps model keys out of the comparison inventory, whole %s',
    async (whole) => {
      const { report } = await compareContainer(whole, [], { privateKey: 12 });
      expect(report.status).toBe('passed');
      expect(JSON.stringify(report.comparisons)).not.toContain('privateKey');
      expect(draftCredit(report)).toBe(whole ? 'support' : undefined);
    },
  );
  it.each(['/a~1b~0', '/a~1b~0/0'])('requires whole scope for %s', async (path) => {
    const partial = await compareContainer(false, [path]);
    expect(partial.report.unverifiedRequiredPaths).toEqual([path]);
    expect(partial.content).toBeUndefined();
    const complete = await compareContainer(true, [path]);
    expect(complete.report.status).toBe('passed');
    expect(complete.report.comparisons?.paths).toEqual([
      { positions: [0, 0], checkIndex: 0 },
      { positions: [0, 1], checkIndex: 0 },
    ]);
  });
  it('requires the actual descendant even for a whole-object check', async () => {
    const result = await compareContainer(true, ['/a~1b~0/2']);
    expect(result.report.unverifiedRequiredPaths).toEqual(['/a~1b~0/2']);
  });
  it('retains an explicit entry for an empty container', async () => {
    const result = await compareContainer(true, ['/a~1b~0'], []);
    expect(result.report.comparisons?.paths).toEqual([{ checkIndex: 0 }]);
  });
  it.each([128, 129])('records the bound at %i values', async (n) => {
    const result = await compareContainer(true, ['/a~1b~0'], Array(n).fill(1));
    expect(result.report.comparisons?.paths).toHaveLength(128);
    expect(result.report.comparisons?.truncated).toBe(n > 128);
    expect(Object.isFrozen(result.report.comparisons?.paths)).toBe(true);
  });
});

it.each([false, true])(
  'separates the period obligation from a required reading, value compared %s',
  async (measured) => {
    const config = resolveAnswerValidation({
      id: 'station',
      version: '1',
      agentChecks: ['claims'],
      requiredPaths: [check.path],
      requestedFacts: {
        source: 'app',
        requestId: 'weather',
        items: [
          {
            field: 'temperature',
            origin: 'app',
            checkId: check.id,
            time: { scope: 'morning', checkId: 'time' },
          },
        ],
      },
      validate: () => ({
        checks: [
          { ...check, id: 'time', comparedWith: { record: 'survey-time', shows: 'support' } },
          { ...check, ...(measured && { comparedWith: record }) },
        ],
      }),
    });
    const { report, content } = await executeAnswerValidation(
      JSON.stringify(reading),
      parser,
      config,
      undefined,
      scope,
      undefined,
      undefined,
      () => [
        { id: 'agent:claims:temperature', path: 'temperature', disposition: 'not-applicable' },
      ],
    );
    expect(report.requestedFacts?.items[0].time).toBe('supported');
    expect(report.status).toBe(measured ? 'passed' : 'unverified');
    expect(report.unverifiedRequiredPaths).toEqual(measured ? undefined : [check.path]);
    expect(content).toBe(measured ? JSON.stringify(reading) : undefined);
  },
);

it('refuses to upgrade a modified saved report', async () => {
  const { report } = await validate(record);
  expect(draftCredit(report)).toBe('support');
  expect(draftCredit({ ...report, checked: 0 })).toBeUndefined();
  expect(
    draftCredit({ ...report, mode: report.mode === 'observe' ? 'enforce' : 'observe' }),
  ).toBeUndefined();
  expect(draftCredit({ ...report, requestedFacts: {} })).toBeUndefined();
});
