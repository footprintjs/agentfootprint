import type { RedactionPolicy } from 'footprintjs';
import { describe, expect, it, vi } from 'vitest';
import {
  Agent,
  allow,
  AnswerValidationError,
  defineTool,
  toolFieldVerification,
  type AnswerValidationOptions,
} from '../../src/index.js';
import { mock } from '../../src/llm-providers.js';
import { assessAnswer, recordRun } from '../../src/observe.js';
import { conversationRedaction } from '../../src/doors/security.js';
import { claim, day, hour } from '../core/agent/evidence/time-claim.fixture.js';

const raw = '{"tempF":75}';
const corrected = '{"tempF":72}';
const changed = { checkIndex: 0, change: 'changed' };
const unchanged = { checkIndex: 0, change: 'unchanged' };
const reading = { tempF: 72 };
const check: AnswerValidationOptions = {
  id: 'reading',
  version: '1',
  validate: () => ({
    checks: [{ path: '/tempF', id: 'temperature', disposition: 'checked-pass' }],
  }),
};

async function capture(
  parse: (v: unknown) => unknown,
  options: {
    text?: string;
    second?: string;
    reliability?: boolean;
    rewrite?: string;
    redact?: RedactionPolicy;
    policy?: AnswerValidationOptions;
    time?: boolean;
  } = {},
) {
  const text = options.text ?? raw;
  const source = mock({ replies: [text, options.second ?? text], chunkDelayMs: 0 });
  // Streaming never retries after the first chunk. Exercise the complete-only gate.
  const provider = options.reliability
    ? { name: 'mock', complete: source.complete.bind(source) }
    : source;
  const policy = options.policy ?? check;
  const validate = vi.fn(policy.validate);
  const parser = vi.fn(parse);
  const builder = Agent.create({ model: 'offline', provider, redact: options.redact })
    .outputSchema({ parse: parser }, { retries: options.second ? 1 : 0 })
    .answerValidation({ ...policy, validate });
  if (options.time)
    builder.time({ zone: 'UTC' }).namesAndNumbersFromEvidence({
      timeClaim: { ...claim, read: (text) => (text === corrected ? hour : day) },
    });
  if (options.reliability)
    builder.reliability({
      postDecide: [
        {
          kind: 'retry',
          when: (s) => s.errorKind === 'schema-fail' && s.attempt < 2,
          then: 'retry',
        },
      ],
    });
  if (options.rewrite)
    builder.messageMiddleware({
      name: 'rewrite',
      onMessage: (message) =>
        message.phase === 'output' ? allow(options.rewrite, 'replace') : allow(),
    });
  const agent = builder.build();
  const recorder = recordRun(agent);
  try {
    let delivered;
    try {
      delivered = await agent.run({
        message: 'Read the temperature.',
        ...(options.time && { time: { now: day.to, window: day } }),
      });
    } catch (error) {
      if (!(error instanceof AnswerValidationError)) throw error;
      delivered = error;
    }
    const live = await agent.assessment();
    const report = agent.answerValidation()!;
    const wire = JSON.stringify(recorder.toRecording());
    const saved = JSON.parse(wire);
    const reopened = assessAnswer(saved);
    expect(reopened.parserHistory).toEqual(report.parserHistory);
    if (live) expect(live.parserHistory).toEqual(report.parserHistory);
    return {
      report,
      delivered,
      saved,
      wire,
      parser,
      validate,
      history: report.parserHistory,
      live,
      reopened,
    };
  } finally {
    recorder.stop();
    await agent.shutdown();
  }
}

describe('parser history alongside served field checks', () => {
  it('the station example keeps the converted sample and unconverted depth distinct', async () => {
    const example = await import('../../examples/features/140-tool-field-verification.js');
    const report = JSON.parse(await example.run(example.meta.defaultInput ?? 'Read.'));
    expect(report.checks).toContainEqual(
      expect.objectContaining({ path: '/flooded', disposition: 'checked-fail' }),
    );
    expect(report.fields).toContainEqual({ path: '/samples', change: 'changed' });
    expect(report.fields).toContainEqual({ path: '/depth_m', change: 'unchanged' });
    expect(report.checks).toContainEqual(
      expect.objectContaining({ path: '/depth_m', disposition: 'checked-fail' }),
    );
  });
  it.each([false, true])(
    '75 → 72 is checked against the served 72, tool rewrite=%s',
    async (rewrite) => {
      const parse = vi.fn((value: unknown) => Object.assign(value as object, reading));
      const execute = vi.fn(() => ({ city: 'Boston', tempF: rewrite ? 90 : 72 }));
      const read = vi.fn((occurrence: string) => ({ occurrence, revision: 'r1', values: {} }));
      const plan = toolFieldVerification({
        source: { mode: 'tool', name: 'weather' },
        task: 'weather',
        projection: 'served',
        target: { argument: 'location', field: 'city', value: 'Boston' },
        fields: [
          { key: 'city', kind: 'text' },
          { key: 'tempF', kind: 'measurement' },
        ],
        revision: 'r1',
        allowed: () => true,
        read,
      });
      const provider = mock({
        chunkDelayMs: 0,
        replies: [
          { toolCalls: [{ name: 'weather', id: 'one', args: { location: 'Boston' } }] },
          '{"city":"Boston","tempF":75}',
        ],
      });
      const builder = Agent.create({ model: 'offline', provider }).tool(
        defineTool({
          name: 'weather',
          description: 'Read weather',
          inputSchema: { type: 'object', properties: { location: { type: 'string' } } },
          execute,
        }),
      );
      if (rewrite)
        builder.toolMiddleware({
          name: 'edit',
          onToolResult: () => allow({ city: 'Boston', tempF: 72 }, 'updated'),
        });
      const agent = builder
        .outputSchema({ parse })
        .answerVerification({ ...plan, base: check })
        .build();
      const recorder = recordRun(agent);
      try {
        expect(await agent.runTyped({ message: 'Read the weather.' })).toEqual({
          city: 'Boston',
          tempF: 72,
        });
        const report = agent.answerValidation()!;
        expect(report).toMatchObject({ status: 'passed', toolFieldSource: 'served' });
        expect(report.checks[2]).toMatchObject({
          path: '/tempF',
          reason: rewrite ? 'matches-rewrite' : 'matches-served',
        });
        const history = {
          attempt: 1,
          fields: [
            changed,
            { ...unchanged, checkIndex: 1 },
            { ...changed, checkIndex: 2 },
            { ...unchanged, checkIndex: 5 },
          ],
        };
        expect(report.parserHistory).toEqual(history);
        const saved = JSON.parse(JSON.stringify(recorder.toRecording()));
        expect(await agent.assessment()).toMatchObject({
          standing: 'known',
          parserHistory: history,
        });
        expect(assessAnswer(saved)).toMatchObject({ standing: 'known', parserHistory: history });
        for (const fn of [parse, execute, read]) expect(fn).toHaveBeenCalledTimes(1);
        expect(JSON.stringify(report.parserHistory)).not.toMatch(/Boston|tempF|city|72|75/);
      } finally {
        recorder.stop();
        await agent.shutdown();
      }
    },
  );
});

describe('input and admitted JSON fields', () => {
  it.each([
    [corrected, 'unchanged'],
    ['  { "tempF" : 72.00 }\n', 'unchanged'],
    ['\x60\x60\x60json\n{"tempF":7.2e1}\n\x60\x60\x60', 'unchanged'],
    [raw, 'changed'],
    ['{"tempF":"72"}', 'changed'],
    ['{"tempF":null}', 'changed'],
    ['{}', 'added'],
    ['{"tempF":75,"tempF":72}', 'unknown'],
    ['{"tempF":75,"temp\\u0046":72}', 'unknown'],
    ['{"tempF":72.0000000000000001}', 'unknown'],
  ])('compares %s', async (text, change) => {
    const result = await capture(() => reading, { text });
    expect(result.delivered).toBe(corrected);
    expect(result.history).toEqual({ attempt: 1, fields: [{ checkIndex: 0, change }] });
    expect(result.parser).toHaveBeenCalledTimes(1);
    expect(result.validate).toHaveBeenCalledTimes(1);
  });

  it('tracks removal, a missing value, object key order and escaped paths without cloning labels', async () => {
    const result = await capture(() => ({ item: [{ 'a/~': { x: 1, y: false } }] }), {
      text: '{"tempF":null,"item":[{"a/~":{"y":false,"x":1}}]}',
      policy: {
        ...check,
        validate: () => ({
          checks: [
            { id: 'old', path: '/tempF', disposition: 'not-applicable' },
            { id: 'absent', path: '/rain', disposition: 'not-applicable' },
            { id: 'item', path: '/item/0/a~1~0', disposition: 'checked-pass' },
            { id: 'whole', disposition: 'checked-pass' },
          ],
        }),
      },
    });
    expect(result.history?.fields).toEqual([
      { checkIndex: 0, change: 'removed' },
      { checkIndex: 1, change: 'unknown' },
      { checkIndex: 2, change: 'unchanged' },
    ]);
  });

  it.each(['enforce', 'observe'] as const)(
    'preserves a validator veto in %s mode',
    async (mode) => {
      const result = await capture(() => reading, {
        policy: {
          ...check,
          mode,
          validate: () => ({
            checks: [{ id: 'veto', path: '/tempF', disposition: 'checked-fail' }],
          }),
        },
      });
      expect(result.report.status).toBe('failed');
      expect(result.history?.fields).toEqual([changed]);
      if (mode === 'enforce') expect(result.delivered).toBeInstanceOf(AnswerValidationError);
      else expect(result.delivered).toBe(corrected);
    },
  );

  it('preserves a non-JSON parser failure without a second parse', async () => {
    const result = await capture(() => ({ tempF: Infinity }));
    expect(result.report.reason).toBe('non-json-candidate');
    expect(result.parser).toHaveBeenCalledTimes(1);
    expect(result.validate).not.toHaveBeenCalled();
    expect(result.history).toBeUndefined();
  });

  it('fails a rejected attempt once and keeps its comparison unknown', async () => {
    const result = await capture(() => {
      throw Error('shape');
    });
    expect(result.report).toMatchObject({ status: 'unverified', reason: 'schema-rejected' });
    expect(result.delivered).toBeInstanceOf(AnswerValidationError);
    expect(result.parser).toHaveBeenCalledTimes(1);
    expect(result.validate).not.toHaveBeenCalled();
    expect(result.history).toBeUndefined();
  });
});

describe('the final exact attempt only', () => {
  it('separates an identical retry from a rejected draft', async () => {
    let calls = 0;
    const result = await capture(
      () => {
        if (++calls === 1) throw new Error('shape');
        return reading;
      },
      { second: raw },
    );
    expect(result.history).toEqual({ attempt: 2, fields: [changed] });
    expect(result.parser).toHaveBeenCalledTimes(2);
    expect(result.delivered).toBe(corrected);
  });

  it('does not label a change on a rejected draft as a change on the final draft', async () => {
    const result = await capture(
      (v) => {
        if ((v as typeof reading).tempF !== 72) throw new Error('shape');
        return reading;
      },
      { second: corrected },
    );
    expect(result.history).toEqual({ attempt: 2, fields: [unchanged] });
  });

  it('compares the original input before in-place edits and rejects later mutation', async () => {
    const result = await capture((v) => {
      const value = v as typeof reading;
      value.tempF = 72;
      queueMicrotask(() => {
        value.tempF = 75;
      });
      return value;
    });
    expect(result.history?.fields).toEqual([changed]);
    expect(result.delivered).toBe(corrected);
  });

  it('tracks an app check and an agent claim with a dot path separately', async () => {
    const provider = mock({ reply: '{"reading":{"tempF":75}}' });
    const agent = Agent.create({ model: 'offline', provider })
      .outputSchema({ parse: () => ({ reading }) })
      .claims({ 'reading.tempF': { entity: 'one', field: 'tempF' } })
      .answerValidation({
        ...check,
        agentChecks: ['claims'],
        validate: () => ({
          checks: [{ id: 'host', path: '/reading/tempF', disposition: 'checked-pass' }],
        }),
      })
      .build();
    try {
      await agent.run({ message: 'Read' });
      expect(agent.answerValidation()?.parserHistory?.fields).toEqual([
        changed,
        { ...changed, checkIndex: 1 },
      ]);
    } finally {
      await agent.shutdown();
    }
  });

  it('keeps parser edits separate from the library-written negative field', async () => {
    const parse = vi.fn(() => ({ ...reading, negatives: [] }));
    const provider = mock({ reply: '{"tempF":75,"negatives":[]}' });
    const items = {
      type: 'object',
      properties: {
        kind: { type: 'string' },
        restsOn: { type: 'array', items: { type: 'string' } },
      },
      required: ['kind', 'restsOn'],
    };
    const agent = Agent.create({ model: 'offline', provider })
      .tool(
        defineTool({
          name: 'read',
          description: 'Read',
          inputSchema: { type: 'object', properties: {} },
          execute: () => reading,
        }),
      )
      .outputSchema(
        { parse },
        {
          strategy: 'instruct',
          jsonSchema: {
            type: 'object',
            properties: { tempF: { type: 'number' }, negatives: { type: 'array', items } },
            required: ['tempF', 'negatives'],
          },
        },
      )
      .negativeClaims({ field: 'negatives', tools: ['read'] })
      .answerValidation({
        ...check,
        validate: () => ({
          checks: [
            { id: 'temperature', path: '/tempF', disposition: 'checked-pass' },
            { id: 'absence', path: '/negatives', disposition: 'not-applicable' },
          ],
        }),
      })
      .build();
    try {
      await agent.run({ message: 'Read' });
      expect(parse).toHaveBeenCalledTimes(1);
      expect(agent.answerValidation()?.parserHistory?.fields).toEqual([
        changed,
        { checkIndex: 1, change: 'unknown' },
      ]);
    } finally {
      await agent.shutdown();
    }
  });

  it('uses the transforming result admitted by the time check', async () => {
    const result = await capture(() => reading, { time: true });
    expect(result.history?.fields).toEqual([changed]);
    expect(result.parser).toHaveBeenCalledTimes(1);
    expect(result.delivered).toBe(corrected);
  });

  it('reuses a reliability parse only for the same candidate', async () => {
    const result = await capture(() => reading, { reliability: true });
    expect(result.parser).toHaveBeenCalledTimes(1);
    expect(result.history?.fields).toEqual([changed]);
    const replaced = await capture(() => reading, { reliability: true, rewrite: corrected });
    expect(replaced.parser).toHaveBeenCalledTimes(2);
    expect(replaced.history?.fields).toEqual([unchanged]);
  });

  it.each([true, false])(
    'never re-parses identical rejected middleware bytes, time %s',
    async (time) => {
      let count = 0;
      const result = await capture(
        () => {
          if (++count === 1) throw Error('first attempt');
          return reading;
        },
        { time, rewrite: raw, second: corrected },
      );
      expect(result.parser).toHaveBeenCalledTimes(2);
      expect(result.saved.snapshot.sharedState.outputAttempts[0].outcome).toBe('retried');
      expect(result.saved.snapshot.sharedState.outputAttempts[0].brokenBy).toBeUndefined();
    },
  );
  it('uses the same pre-chain parse to diagnose a breaking middleware rewrite', async () => {
    const result = await capture(
      (v) => {
        if ((v as typeof reading).tempF !== 75) throw new Error('invalid rewrite');
        return reading;
      },
      { reliability: true, rewrite: corrected },
    );
    expect(result.parser).toHaveBeenCalledTimes(2);
    expect(result.delivered).toBeInstanceOf(AnswerValidationError);
    expect(result.history).toBeUndefined();
    expect(result.saved.snapshot.sharedState.outputAttempts.at(-1).brokenBy).toBe('rewrite');
  });

  it('uses the final provider response alone when reliability retries a schema failure', async () => {
    let attempts = 0;
    const result = await capture(
      () => {
        if (++attempts === 1) throw Error('first attempt');
        return reading;
      },
      { reliability: true, second: corrected },
    );
    expect(result.parser).toHaveBeenCalledTimes(2);
    expect(result.history?.fields).toEqual([unchanged]);
  });
});

describe('sparse, old and redacted recordings', () => {
  it.each(['checks.0.path', 'checks.0.id', 'candidateDigest', 'checked'])(
    'hides the scope when %s is withheld',
    async (field) => {
      const result = await capture(() => reading, {
        policy: { ...check, mode: 'enforce' },
        redact: { fields: { answerValidation: [field] } },
      });
      expect(result.live?.support?.scope).toBeUndefined();
      expect(result.reopened.support?.scope).toBeUndefined();
    },
  );
  it('omits a missing, unbound or malformed signal on reopen', async () => {
    const { saved, history } = await capture(() => reading);
    expect(history).toBeDefined();
    const state = saved.snapshot.sharedState;
    for (const signal of [
      undefined,
      { ...history, attempt: 2 },
      { attempt: 1, fields: [changed, changed] },
      { attempt: 1, fields: [{ checkIndex: 0, change: 'arbitrary payload' }] },
    ]) {
      state.answerValidation.parserHistory = signal;
      expect(assessAnswer(saved).parserHistory).toBeUndefined();
    }
  });

  it.each([
    conversationRedaction(),
    { keys: ['outputAttempts'] },
    { keys: ['history'] },
    { keys: ['answerValidation'] },
    { fields: { answerValidation: ['checks.0.path'] } },
  ])('does not republish excluded evidence %j', async (redact) => {
    const result = await capture(() => reading, { redact });
    expect(result.history).toBeUndefined();
    expect(result.wire).not.toContain('parserHistory');
  });
});
