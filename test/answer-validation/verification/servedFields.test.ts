import { describe, expect, it, vi } from 'vitest';
import {
  Agent,
  allow,
  ask,
  isPaused,
  checkInApproved,
  AnswerValidationError,
  defineTool,
  deny,
  toolFieldVerification,
  type AnswerValidationOptions,
  type ToolFieldVerificationOptions,
} from '../../../src/index.js';
import { pausedRequest } from '../../helpers/pausedRequest.js';
import { mock } from '../../../src/llm-providers.js';
import { assessAnswer, recordRun } from '../../../src/observe.js';
import { NoOpCacheStrategy } from '../../../src/cache/index.js';
import { routeVerification } from '../../../src/answer-validation/verification/index.js';
import { verificationPin } from '../../../src/answer-validation/verification/pin.js';
import {
  executeAnswerValidation,
  resolveAnswerValidation,
} from '../../../src/answer-validation/validate.js';

const reading = { city: 'Boston', tempF: 72 };
const policy: ToolFieldVerificationOptions = {
  task: 'weather',
  revision: 'current',
  fields: [
    { key: 'city', kind: 'text' },
    { key: 'tempF', kind: 'measurement' },
  ],
  source: { mode: 'tool', name: 'weather' },
  projection: 'served',
  target: { field: 'city', argument: 'location', value: 'Boston' },
  allowed: (id) => id === undefined || id === 'one',
  read: (occurrence) => ({ occurrence, revision: 'current', values: { ...reading, tempF: 75 } }),
};
const base: AnswerValidationOptions = {
  id: 'weather-policy',
  version: '1',
  mode: 'enforce',
  validate: (answer) => ({
    checks: [
      {
        id: 'weather:range',
        path: '/tempF',
        disposition:
          Math.abs((answer as typeof reading).tempF) <= 150 ? 'checked-pass' : 'checked-fail',
      },
    ],
  }),
};

interface Case {
  answer?: unknown;
  result?: unknown;
  query?: string;
  rewriteQuery?: string;
  rewriteResult?: typeof reading;
  editResult?: Partial<typeof reading>;
  denyResult?: boolean;
  policy?: Partial<ToolFieldVerificationOptions>;
  observe?: boolean;
  noLayer?: boolean;
  redact?: boolean;
  cut?: boolean;
  ambiguous?: boolean;
  dropBody?: boolean;
  mutateArgs?: boolean;
  omitArgument?: boolean;
}

async function run(options: Case = {}) {
  const config = { ...policy, ...options.policy };
  const read = vi.fn(config.read);
  const plan = toolFieldVerification({ ...config, read });
  const args = options.omitArgument ? {} : { location: options.query ?? 'Boston' };
  const call = { name: 'weather', id: 'one', args };
  const provider = mock({
    replies: [
      { toolCalls: options.ambiguous ? [call, { ...call, id: 'two' }] : [call] },
      { content: JSON.stringify(options.answer ?? reading) },
    ],
  });
  const cache = new NoOpCacheStrategy();
  const entries: unknown[] = [];
  const builder = Agent.create({
    provider,
    model: 'offline',
    ...(options.redact && { redact: { keys: ['history'] } }),
    ...(options.cut && { maxToolResultChars: 1000 }),
    ...(options.dropBody && {
      cacheStrategy: {
        name: cache.name,
        extractMetrics: cache.extractMetrics,
        async prepareRequest(request) {
          return {
            request: { ...request, messages: request.messages.filter((m) => m.role !== 'tool') },
            markersApplied: [],
          };
        },
      },
    }),
  }).tool(
    defineTool({
      name: 'weather',
      description: 'Read the current temperature',
      inputSchema: { type: 'object', properties: { location: { type: 'string' } } },
      execute(input) {
        entries.push(input.location);
        if (options.mutateArgs) Object.assign(input, { location: 'Boston' });
        return options.result ?? { ...reading };
      },
    }),
  );
  if (options.rewriteQuery)
    builder.toolMiddleware({
      name: 'choose-location',
      onToolCall: () => allow({ location: options.rewriteQuery }, 'Apply the selected location.'),
    });
  if (options.editResult)
    builder.toolMiddleware({
      name: 'edit-reading',
      onToolResult({ result }) {
        Object.assign(result as object, options.editResult);
        return allow();
      },
    });
  if (options.rewriteResult || options.denyResult)
    builder.toolMiddleware({
      name: 'shape-reading',
      onToolResult: () =>
        options.denyResult
          ? deny('Withheld.')
          : allow(options.rewriteResult, 'Change the reading.'),
    });
  const typed = builder
    .outputSchema({ parse: (v) => v })
    .answerVerification(options.observe ? plan : { ...plan, base });
  if (!options.noLayer) typed.answerLayer();
  const agent = typed.build();
  const recorder = recordRun(agent);
  try {
    let delivered = false;
    try {
      await agent.run({ message: 'Read the weather.' });
      delivered = true;
    } catch (e) {
      expect(e).toBeInstanceOf(AnswerValidationError);
    }
    const saved = JSON.parse(JSON.stringify(recorder.toRecording()));
    const live = agent.answerValidation()!;
    const report = saved.snapshot.sharedState.answerValidation;
    if (!options.redact) expect(report).toEqual(live);
    const before = read.mock.calls.length;
    const standing = options.noLayer || options.redact ? undefined : assessAnswer(saved).standing;
    expect(read).toHaveBeenCalledTimes(before);
    return {
      entries,
      delivered,
      read,
      standing,
      report: live,
      saved,
      failed: live.checks.filter((row) => row.disposition === 'checked-fail').map((row) => row.id),
    };
  } finally {
    recorder.stop();
    await agent.shutdown();
  }
}

describe('served tool field verification through Agent', () => {
  it.each([72, 75])(
    'uses the submitted 72 even when the host supplies 75 and the proposal is %i',
    async (tempF) => {
      const result = await run({ answer: { ...reading, tempF } });
      expect(result.report.toolFieldSource).toBe('served');
      expect(result.delivered).toBe(tempF === 72);
      expect(result.standing).toBe(tempF === 72 ? 'known' : 'not-sure');
      expect(result.read).toHaveBeenCalledTimes(1);
      const history = result.saved.snapshot.sharedState.history;
      expect(JSON.parse(history.find((m: { role: string }) => m.role === 'tool').content)).toEqual(
        reading,
      );
      expect(
        result.report.checks.find((row) => row.path === '/tempF' && row.id.startsWith('tempF:')),
      ).toMatchObject({
        id: 'tempF:served-measurement@1',
        reason: tempF === 72 ? 'matches-served' : 'differs-from-served',
      });
      const savedSteps = result.saved.snapshot.subflowResults.final.treeContext.history;
      expect(
        savedSteps.filter((s: { stageId: string }) =>
          s.stageId.startsWith('final/stand-verifier-'),
        ),
      ).toHaveLength(5);
      expect(JSON.stringify(result.report.checks)).not.toMatch(/Boston|72|75|location|current|one/);
    },
  );

  it('groups value comparisons per field without crediting a range check', async () => {
    const { saved, read } = await run();
    const before = read.mock.calls.length;
    const { scope } = assessAnswer(saved).support!;
    expect(scope?.fields).toEqual([
      { field: 'city', sources: ['served', 'target'], checkIndexes: [1, 5] },
      { field: 'tempF', sources: ['served'], checkIndexes: [2] },
    ]);
    expect(scope?.summary).toContain('the tool message sent to the model');
    expect(JSON.stringify(scope)).not.toMatch(/72|Boston|location/);
    expect(read).toHaveBeenCalledTimes(before);
    const host = await run({
      answer: { ...reading, tempF: 75 },
      policy: { projection: undefined, target: undefined },
    });
    expect(assessAnswer(host.saved).support?.scope?.fields).toEqual([
      { field: 'city', sources: ['host-read'], checkIndexes: [1] },
      { field: 'tempF', sources: ['host-read'], checkIndexes: [2] },
    ]);
    const rewrite = await run({ result: { ...reading, tempF: 75 }, rewriteResult: reading });
    expect(assessAnswer(rewrite.saved).support?.scope?.summary).toContain('rewritten tool message');
    const observed = await run({ observe: true });
    expect(assessAnswer(observed.saved).support).toBeUndefined();
    expect(observed.report.checks.every((c) => !c.supportSource)).toBe(true);
  });

  it('retains the original host reading and clearly identifies its source', async () => {
    const result = await run({
      answer: { ...reading, tempF: 75 },
      policy: { projection: undefined, target: undefined },
    });
    expect(result.delivered).toBe(true);
    expect(result.report.toolFieldSource).toBe('host-read');
    expect(result.report.checks.at(-1)).toMatchObject({
      id: 'tempF:tool-measurement@1',
      reason: 'matches-read',
    });
  });

  it('can verify just the served fields without a target or answer layer', async () => {
    const result = await run({ noLayer: true, policy: { target: undefined } });
    expect(result.report.status).toBe('passed');
    expect(result.report.checks).toHaveLength(3);
  });

  it('detects a wrong query even when the answer and actual result both say Boston', async () => {
    const result = await run({ query: 'SF' });
    expect(result.entries).toEqual(['SF']);
    expect(result.failed).toEqual(['target-argument:served-target-argument@1']);
    expect(result.delivered).toBe(false);
    const observed = await run({ query: 'SF', observe: true });
    expect(observed.delivered).toBe(true);
    expect(observed.failed).toEqual(result.failed);
    expect(observed.report.mode).toBe('observe');
  });

  it('reads the argument after middleware and before the tool can change it', async () => {
    const corrected = await run({ query: 'SF', rewriteQuery: 'Boston' });
    expect(corrected.entries).toEqual(['Boston']);
    expect(corrected.delivered).toBe(true);
    const diverted = await run({ rewriteQuery: 'SF', mutateArgs: true });
    expect(diverted.entries).toEqual(['SF']);
    expect(diverted.failed).toEqual(['target-argument:served-target-argument@1']);
  });

  it('judges the served rewrite separately from the original return', async () => {
    const result = await run({ result: { city: 'SF', tempF: 75 }, rewriteResult: reading });
    expect(result.failed).toEqual(['target-returned:served-target-returned@1']);
    expect(result.report.checks.map((c) => c.reason)).toContain('matches-rewrite');
    const changed = await run({ rewriteResult: { ...reading, tempF: 75 } });
    expect(changed.failed).toEqual(['tempF:served-measurement@1']);
    expect(changed.report.checks.map((c) => c.reason)).toContain('differs-from-rewrite');
    expect(
      (await run({ answer: { ...reading, tempF: 75 }, rewriteResult: { ...reading, tempF: 75 } }))
        .delivered,
    ).toBe(true);
  });

  it.each([true, false])('retains in-place edits before serving with target=%s', async (target) => {
    const policy = target ? {} : { target: undefined };
    const editResult = { tempF: 75 };
    const changed = await run({ policy, editResult });
    expect(changed.delivered).toBe(false);
    expect(changed.failed).toEqual(['tempF:served-measurement@1']);
    expect(changed.report.checks.map((c) => c.reason)).toContain('differs-from-rewrite');
    const matches = await run({ policy, editResult, answer: { ...reading, ...editResult } });
    expect(matches.delivered).toBe(true);
    expect(matches.report.checks.map((c) => c.reason)).toContain('matches-rewrite');
    const unchanged = await run({ policy, editResult: { tempF: 72 } });
    expect(unchanged.report.checks.map((c) => c.reason)).toContain('matches-served');
    expect(unchanged.report.checks.map((c) => c.reason)).not.toContain('matches-rewrite');
  });

  it('identifies an in-place edit to unwrapped content without granting an original identity', async () => {
    const result = await run({
      result: { content: { ...reading }, effects: [], status: 'success' },
      editResult: { tempF: 75 },
      answer: { ...reading, tempF: 75 },
    });
    expect(result.report.checks.find((c) => c.id.startsWith('tempF:'))?.reason).toBe(
      'matches-rewrite',
    );
    expect(result.report.checks.find((c) => c.id.startsWith('target-returned:'))?.disposition).toBe(
      'unreachable',
    );
    expect(result.report.status).toBe('unverified');
    expect(result.delivered).toBe(false);
  });

  it('retains the original returned city across an in-place correction', async () => {
    const result = await run({
      result: { ...reading, city: 'SF' },
      editResult: { city: 'Boston' },
    });
    expect(result.failed).toEqual(['target-returned:served-target-returned@1']);
    expect(result.report.checks.find((c) => c.id.startsWith('city:'))?.reason).toBe(
      'matches-rewrite',
    );
    expect(result.delivered).toBe(false);
  });

  it.each(['SF', 'Boston'])(
    'checks the %s query and return even if the answer omits city',
    async (city) => {
      const result = await run({
        query: city,
        result: { ...reading, city },
        answer: { tempF: 72 },
      });
      const wrong = city !== 'Boston';
      expect(result.report.checks.slice(1)).toMatchObject([
        { disposition: 'unreachable', reason: 'missing-claim' },
        { disposition: 'checked-pass', reason: 'matches-served' },
        ...['target-argument', 'target-returned'].map((id) => ({
          id: id + ':served-' + id + '@1',
          disposition: wrong ? 'checked-fail' : 'checked-pass',
          reason: wrong ? 'differs-from-target' : 'matches-target',
        })),
        { disposition: 'unreachable', reason: 'missing-claim' },
      ]);
      expect(result.report.status).toBe(wrong ? 'failed' : 'unverified');
      expect(result.report.unverifiedRequiredPaths).toEqual(['/city']);
      expect(result.delivered).toBe(false);
    },
  );

  it('does not bypass authority to check a query when the answer omits city', async () => {
    const result = await run({
      query: 'SF',
      result: { ...reading, city: 'SF' },
      answer: { tempF: 72 },
      policy: { allowed: () => false },
    });
    expect(result.read).not.toHaveBeenCalled();
    expect(result.report.checks.slice(1).every((row) => row.disposition === 'unreachable')).toBe(
      true,
    );
    expect(result.report.status).toBe('unverified');
    expect(result.delivered).toBe(false);
  });

  it('records a separate answer mismatch and does not infer intent from mutual agreement', async () => {
    const sf = { ...reading, city: 'SF' };
    const answer = await run({ answer: sf });
    expect(answer.failed).toEqual(['city:served-text@1', 'target-answer:served-target-answer@1']);
    const all = await run({ answer: sf, result: sf, query: 'SF' });
    expect(all.failed.map((id) => id.split(':')[0])).toEqual([
      'target-argument',
      'target-returned',
      'target-answer',
    ]);
    expect(all.delivered).toBe(false);
  });

  it.each<[string, Case]>([
    ['missing argument', { omitArgument: true }],
    ['placeholder', { result: { city: 'REDACTED', tempF: 72 } }],
    ['opaque envelope identity', { result: { content: reading, effects: [], status: 'success' } }],
    ['missing field', { result: { city: 'Boston' } }],
    ['non-JSON', { result: 'No reading' }],
    ['duplicate member', { result: '{"city":"Boston","tempF":75,"tempF":72}' }],
    ['withheld', { denyResult: true }],
    ['removed before dispatch', { dropBody: true }],
    ['redacted', { redact: true }],
    ['ambiguous', { ambiguous: true }],
    ['truncated', { cut: true, result: { ...reading, padding: 'x'.repeat(3000) } }],
    [
      'wrong revision',
      { policy: { read: (occurrence) => ({ occurrence, revision: 'old', values: reading }) } },
    ],
    [
      'wrong occurrence',
      { policy: { read: () => ({ occurrence: 'other', revision: 'current', values: reading }) } },
    ],
    ['no receipt', { policy: { read: () => undefined } }],
    ['no permission', { policy: { allowed: () => false } }],
  ])('leaves %s unverified and never falls back to the host values', async (_, options) => {
    const result = await run(options);
    expect(result.delivered).toBe(false);
    expect(result.report.status).toBe('unverified');
    if (options.redact || options.ambiguous || options.cut || options.dropBody)
      expect(result.read).not.toHaveBeenCalled();
  });

  it('retires evidence when the grant changes during the receipt read', async () => {
    let allowed = true;
    const result = await run({
      policy: {
        allowed: () => allowed,
        read: async (occurrence) => {
          await Promise.resolve();
          allowed = false;
          return { occurrence, revision: 'current', values: reading };
        },
      },
    });
    expect(result.read).toHaveBeenCalledTimes(1);
    expect(result.delivered).toBe(false);
    expect(result.report.checks.slice(1).every((c) => c.disposition === 'unreachable')).toBe(true);
  });

  it('refuses a copied ledger, even with the right call ID and a fresh host reading', async () => {
    const config = resolveAnswerValidation(routeVerification(toolFieldVerification(policy)));
    const { report } = await executeAnswerValidation(
      JSON.stringify(reading),
      { parse: (v) => v },
      config,
      undefined,
      { conversationId: 'other' },
      undefined,
      { complete: true, calls: [{ callId: 'one', name: 'weather', outcome: 'ok' }] },
    );
    expect(report.status).toBe('unverified');
    expect(report.checked).toBe(0);
  });

  it('refuses a reader transplanted from a different source or a generic host callback', () => {
    const plan = toolFieldVerification(policy);
    const other = toolFieldVerification({ ...policy, source: { mode: 'tool', name: 'other' } });
    expect(() => routeVerification({ ...plan, read: other.read })).toThrow(/served verification/);
    expect(() =>
      routeVerification({
        ...plan,
        read: () => ({ occurrence: 'one', revision: 'current', data: true }),
      }),
    ).toThrow(/served verification/);
    expect(() => routeVerification({ ...plan, allowed: () => true })).toThrow(
      /served verification/,
    );
    expect(() => routeVerification({ ...plan, revision: 'another' })).toThrow(
      /served verification/,
    );
    expect(() => routeVerification({ ...plan, base })).not.toThrow();
  });

  it('keeps a later turn from inheriting a prior successful tool call', async () => {
    const read = vi.fn(policy.read);
    const agent = Agent.create({
      model: 'offline',
      provider: mock({
        replies: [
          { toolCalls: [{ name: 'weather', id: 'one', args: { location: 'Boston' } }] },
          { content: JSON.stringify(reading) },
          { content: JSON.stringify(reading) },
        ],
      }),
    })
      .tool(
        defineTool({
          name: 'weather',
          description: 'Local reading',
          inputSchema: { type: 'object', properties: { location: { type: 'string' } } },
          execute: () => reading,
        }),
      )
      .outputSchema({ parse: (v) => v })
      .answerVerification({ ...toolFieldVerification({ ...policy, read }), base })
      .build();
    try {
      await agent.run('Read.');
      expect(agent.answerValidation()?.status).toBe('passed');
      await expect(agent.run('Again.')).rejects.toBeInstanceOf(AnswerValidationError);
      expect(agent.answerValidation()?.status).toBe('unverified');
      expect(read).toHaveBeenCalledTimes(1);
    } finally {
      await agent.shutdown();
    }
  });

  it('does not promote a resumed tool or its saved call ID to freshly captured evidence', async () => {
    const read = vi.fn(policy.read);
    const agent = Agent.create({
      model: 'offline',
      provider: mock({
        replies: [
          { toolCalls: [{ name: 'weather', id: 'one', args: { location: 'Boston' } }] },
          { content: JSON.stringify(reading) },
        ],
      }),
    })
      .tool(
        defineTool({
          name: 'weather',
          description: 'Local reading',
          inputSchema: { type: 'object', properties: { location: { type: 'string' } } },
          execute: () => reading,
        }),
      )
      .toolMiddleware({ name: 'confirm', onToolCall: () => ask({ question: 'Read?' }) })
      .outputSchema({ parse: (v) => v })
      .answerVerification({ ...toolFieldVerification({ ...policy, read }), base })
      .build();
    try {
      const first = await agent.run({ message: 'Read.' });
      if (!isPaused(first)) throw Error('Expected a pause.');
      await expect(
        agent.resume(
          JSON.parse(JSON.stringify(first.checkpoint)),
          checkInApproved({ request: pausedRequest(first), by: 'fixture' }),
        ),
      ).rejects.toBeInstanceOf(AnswerValidationError);
      expect(agent.answerValidation()?.status).toBe('unverified');
      expect(read).not.toHaveBeenCalled();
    } finally {
      await agent.shutdown();
    }
  });

  it('rejects ambiguous mappings and binds the plan to the field source and argument', () => {
    const pin = (update: Partial<ToolFieldVerificationOptions>) =>
      verificationPin(
        resolveAnswerValidation(routeVerification(toolFieldVerification({ ...policy, ...update }))),
      );
    expect(pin({})).not.toBe(pin({ projection: undefined, target: undefined }));
    expect(pin({})).not.toBe(pin({ target: { ...policy.target!, argument: 'area' } }));
    expect(() => pin({ projection: undefined })).toThrow();
    expect(() => pin({ source: { mode: 'parent', occurrence: 'one' } })).toThrow();
    expect(() => pin({ target: { ...policy.target!, field: 'unbound' } })).toThrow();
    expect(() => pin({ target: { ...policy.target!, value: ' ' } })).toThrow();
    expect(() =>
      pin({
        fields: [
          ...policy.fields,
          ...Array.from({ length: 28 }, (_, i) => ({ key: 'more' + i, kind: 'text' as const })),
        ],
      }),
    ).toThrow();
  });
});
