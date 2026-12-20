import { it, expect, vi } from 'vitest';
import { Agent, defineTool, describedResult } from '../../../src/index.js';
import { mock } from '../../../src/doors/providers.js';
import { guardedTurn, type GuardedTurnOptions } from '../../../src/doors/observe.js';
import { input, error, failure } from '../correction/fixture.js';

const question = 'temperature and rain';
const current = 'temperature';
const priorAction = { input: { ...input, challenged: false }, allowed: () => true };
function fixture(value = 72) {
  const execute = vi.fn(() =>
    describedResult({
      facts: [{ entity: 'station', tempF: 72 }],
      provenance: { source: 'thermometer', measuredAt: '2026-12-18T12:00:00Z' },
    }),
  );
  const create = vi.fn(() =>
    Agent.create({
      model: 'fixture',
      provider: mock({
        thinkingMs: 0,
        chunkDelayMs: 0,
        replies: [
          { toolCalls: [{ name: 'thermometer', id: 'sample', args: {} }] },
          JSON.stringify({ tempF: value, reason: 'UNSAFE fabricated tool history' }),
        ],
      }),
    })
      .tool(
        defineTool({
          name: 'thermometer',
          description: 'Current reading',
          inputSchema: { type: 'object', properties: {} },
          execute,
        }),
      )
      .claims({
        tempF: { entity: 'station', field: 'tempF' },
        rain: { entity: 'station', field: 'rain' },
      })
      .outputSchema({ parse: (v) => v }),
  );
  const options: GuardedTurnOptions = {
    catalog: {
      requestId: 'today',
      fields: [
        {
          names: ['temperature'],
          fact: { field: 'tempF', checkId: 'temperature', tool: 'thermometer' },
        },
        { names: ['rain'], fact: { field: 'rain', checkId: 'rain', tool: 'rain_sensor' } },
      ],
    },
    create,
    allowed: () => true,
    allowSurface: () => true,
    authorizeField: (field) => ({
      label: field === 'tempF' ? 'temperature' : 'rain',
      scoped: true,
    }),
    validation: {
      id: 'weather',
      version: '1',
      validate(v) {
        return {
          checks: [
            {
              id: 'temperature',
              path: '/tempF',
              disposition:
                (v as { tempF?: unknown })?.tempF === 72 ? 'checked-pass' : 'checked-fail',
            },
          ],
        };
      },
    },
  };
  return { options, execute, create };
}
async function chunks(s: AsyncIterable<string>) {
  const all = [];
  for await (const text of s) all.push(text);
  return all;
}
it('settles a single run before publishing any of the three projections', async () => {
  const { options, execute, create } = fixture();
  const turn = guardedTurn(current, options);
  const [a, b, c, d] = await Promise.all([
    turn.read(),
    chunks(turn.text('summary')),
    turn.read('handoff'),
    turn.read(),
  ]);
  expect(a).toMatchObject({ kind: 'verified', text: expect.stringContaining('72') });
  expect(b).toEqual(['text' in a ? a.text : '']);
  expect(c).toEqual(a);
  expect(d.kind).toBe('consumed');
  expect(JSON.stringify([a, b, c])).not.toContain('UNSAFE');
  expect(execute).toHaveBeenCalledTimes(1);
  expect(create).toHaveBeenCalledTimes(1);
});
it('preserves omissions even when every emitted value passes', async () => {
  const { options } = fixture();
  const result = await guardedTurn(question, options).read('summary');
  expect(result).toMatchObject({ kind: 'review', text: expect.stringMatching(/72.*rain/s) });
  expect(await guardedTurn(question, { ...options, mode: 'strict' }).read('handoff')).toEqual({
    kind: 'withheld',
  });
});
it('renders past corrections separately and does not turn an unchallenged handoff into model credit', async () => {
  const { options } = fixture();
  const result = await guardedTurn(current, { ...options, priorAction }).read('handoff');
  expect(result).toMatchObject({
    kind: 'verified',
    text: expect.stringMatching(/72.*Earlier run \(framework\).*No rain check ran/s),
  });
});
it('defends a confirmed prior claim when challenged', async () => {
  const { options } = fixture();
  const record = {
    ...input.record,
    toolCalls: { complete: true, calls: [error] },
    failures: [failure],
  };
  const action = { ...input, record, claim: { ...input.claim, calls: 1, timeouts: 1 } };
  const result = await guardedTurn(current, {
    ...options,
    priorAction: { ...priorAction, input: action },
  }).read('summary');
  expect(result).toMatchObject({
    kind: 'verified',
    text: expect.stringMatching(/Earlier run.*1 rain check ran/s),
  });
});
it.each([
  [1, 1],
  [3, 1],
  [3, 0],
])(
  'withholds unresolved history in strict mode for %i claimed calls and %i timeouts',
  async (calls, timeouts) => {
    const { options, create } = fixture();
    const record = { ...input.record, toolCalls: { complete: true, calls: [error] } };
    const action = { ...input, record, claim: { ...input.claim, calls, timeouts } };
    const config = { ...options, priorAction: { ...priorAction, input: action } };
    const strict = guardedTurn(current, { ...config, mode: 'strict' });
    expect(await strict.read('handoff')).toEqual({ kind: 'withheld' });
    expect(await chunks(strict.text('summary'))).toEqual([]);
    expect(create).not.toHaveBeenCalled();
    const review = await guardedTurn(current, config).read();
    expect(review).toMatchObject({
      kind: 'review',
      text: expect.stringMatching(/Human judgment required.*72/s),
    });
    if (calls === 3) {
      expect('text' in review && review.text).toMatch(
        /Earlier run \(framework\).*1 rain check ran.*unknown.*couldn’t verify the earlier timeout count/s,
      );
    }
  },
);
it('retains a proved correction when the timeout count is disproved or was never claimed', async () => {
  const { options } = fixture();
  const record = { ...input.record, toolCalls: { complete: true, calls: [error] } };
  const { timeouts, ...callsOnly } = input.claim;
  for (const claim of [callsOnly, { ...callsOnly, timeouts }]) {
    const turn = guardedTurn(current, {
      ...options,
      mode: 'strict',
      priorAction: { ...priorAction, input: { ...input, record, claim } },
    });
    expect(await turn.read()).toMatchObject({
      kind: 'verified',
      text: expect.stringMatching(/72.*Earlier run.*1 rain check ran.*unknown/s),
    });
  }
});
it('does not claim zero when history is incomplete', async () => {
  const { options } = fixture();
  const incomplete = {
    ...priorAction,
    input: { ...input, record: { ...input.record, toolCalls: { complete: false, calls: [] } } },
  };
  const config = { ...options, priorAction: incomplete };
  expect(await guardedTurn(current, config).read()).toMatchObject({
    kind: 'review',
    text: expect.stringContaining('couldn’t verify'),
  });
  expect(await guardedTurn(current, { ...config, mode: 'strict' }).read()).toEqual({
    kind: 'withheld',
  });
});
it('requests clarification without a provider call for an unknown clause', async () => {
  const { options, create } = fixture();
  expect(await guardedTurn('temperature and snow', options).read()).toEqual({ kind: 'ask' });
  expect(create).not.toHaveBeenCalled();
});
it('rechecks field, destination and history access on later reads', async () => {
  for (const which of ['surface', 'field', 'prior', 'turn']) {
    const { options } = fixture();
    let yes = true;
    const turn = guardedTurn(current, {
      ...options,
      allowSurface: () => which !== 'surface' || yes,
      allowed: () => which !== 'turn' || yes,
      authorizeField: (f) => (which === 'field' && !yes ? undefined : options.authorizeField!(f)),
      priorAction: { ...priorAction, allowed: () => which !== 'prior' || yes },
    });
    expect((await turn.read()).kind).toBe('verified');
    yes = false;
    expect(await chunks(turn.text('handoff'))).toEqual([]);
    expect(await turn.read('summary')).toEqual({ kind: 'withheld' });
  }
});
it.each(['surface', 'history', 'throw'] as const)(
  'isolates a pending chat denial (%s) while the other recipients share one execution',
  async (which) => {
    let chat = true;
    const { options, create, execute } = fixture();
    const turn = guardedTurn(current, {
      ...options,
      allowSurface(surface) {
        if (surface !== 'answer' || chat) return true;
        if (which === 'throw') throw Error('private');
        return which === 'history';
      },
      priorAction: {
        ...priorAction,
        allowed: (surface) => surface !== 'answer' || which !== 'history' || chat,
      },
    });
    const first = turn.read();
    const second = turn.read('summary');
    chat = false;
    expect(await first).toEqual({ kind: 'withheld' });
    const summary = await second;
    expect(summary).toMatchObject({ kind: 'verified', text: expect.stringContaining('72') });
    expect(await turn.read('handoff')).toEqual(summary);
    expect(await turn.read()).toEqual({ kind: 'consumed' });
    expect(create).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenCalledTimes(1);
  },
);
it('starts only once an authorized recipient arrives after the pending recipients lose access', async () => {
  const { options, create, execute } = fixture();
  let allowed = true;
  const turn = guardedTurn(current, {
    ...options,
    allowSurface: (surface) => surface === 'handoff' || allowed,
  });
  const pending = Promise.all([turn.read(), chunks(turn.text('summary'))]);
  allowed = false;
  expect(await pending).toEqual([{ kind: 'withheld' }, []]);
  expect(create).not.toHaveBeenCalled();
  expect(await chunks(turn.text('handoff'))).toEqual([expect.stringContaining('72')]);
  expect(execute).toHaveBeenCalledTimes(1);
});
it('blocks a contradicted typed value even in review mode', async () => {
  const { options } = fixture(75);
  const turn = guardedTurn(current, options);
  expect(await chunks(turn.text())).toEqual([]);
  expect(await turn.read('summary')).toEqual({ kind: 'withheld' });
});
it('withholds on policy failure, cancellation or synchronous revocation before run', async () => {
  const { options, create } = fixture();
  let allow = true;
  const revoked = guardedTurn(current, { ...options, allowed: () => allow }).read();
  allow = false;
  expect(await revoked).toEqual({ kind: 'withheld' });
  expect(
    await chunks(
      guardedTurn(current, {
        ...options,
        allowSurface() {
          throw Error('private');
        },
      }).text(),
    ),
  ).toEqual([]);
  expect(await guardedTurn(current, { ...options, signal: AbortSignal.abort() }).read()).toEqual({
    kind: 'cancelled',
  });
  expect(create).not.toHaveBeenCalled();
});
it('rejects a conflicting mandatory plan instead of weakening it', () => {
  const { options, create } = fixture();
  const validation = {
    ...options.validation,
    agentChecks: ['claims'] as const,
    requestedFacts: {
      requestId: 'all',
      source: 'app',
      onGap: 'withhold',
      items: [{ field: 'rain', origin: 'app', checkId: 'rain' }],
    } as const,
  };
  expect(() => guardedTurn(current, { ...options, validation })).toThrow('one source');
  expect(create).not.toHaveBeenCalled();
});
it('validates the whole policy without invoking accessors or relaxing repeated checks', () => {
  const { options } = fixture();
  const getter = vi.fn(() => options.validation.validate);
  expect(() =>
    guardedTurn(current, {
      ...options,
      validation: {
        ...options.validation,
        get validate() {
          return getter();
        },
      },
    }),
  ).toThrow();
  expect(getter).not.toHaveBeenCalled();
  expect(() =>
    guardedTurn(current, {
      ...options,
      validation: { ...options.validation, agentChecks: ['claims', 'claims'] },
    }),
  ).toThrow();
});
it('never invokes a prior record getter and never sends the question when access fails', async () => {
  const { options, create } = fixture();
  const getter = vi.fn(() => input.record);
  const turn = guardedTurn(current, {
    ...options,
    priorAction: {
      ...priorAction,
      input: {
        ...input,
        get record() {
          return getter();
        },
      },
    },
  });
  expect(await turn.read('handoff')).toEqual({ kind: 'withheld' });
  expect(getter).not.toHaveBeenCalled();
  expect(create).not.toHaveBeenCalled();
});
it('does not run an accessor on a denied prior action', async () => {
  const { options, create } = fixture();
  const getter = vi.fn(() => input);
  const turn = guardedTurn(current, {
    ...options,
    priorAction: {
      get input() {
        return getter();
      },
      allowed: () => false,
    },
  });
  expect(await turn.read('summary')).toEqual({ kind: 'withheld' });
  expect(getter).not.toHaveBeenCalled();
  expect(create).not.toHaveBeenCalled();
});
it('a successful shared lookup does not establish that every requested field was returned', async () => {
  const { options, execute } = fixture();
  const fields = options.catalog.fields.map((entry) => ({
    ...entry,
    fact: { ...entry.fact, tool: 'thermometer' },
  }));
  const turn = guardedTurn(question, { ...options, catalog: { ...options.catalog, fields } });
  for (const surface of ['answer', 'handoff', 'summary'] as const) {
    const result = await turn.read(surface);
    expect(result).toMatchObject({ kind: 'review', text: expect.stringContaining('72') });
    expect('text' in result && result.text).toContain(
      'I have no verified value for rain in this answer.',
    );
    expect('text' in result && result.text).not.toContain('received a result for rain');
  }
  expect(execute).toHaveBeenCalledTimes(1);
});
