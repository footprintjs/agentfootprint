import { describe, expect, it, vi } from 'vitest';
import {
  Agent,
  defineTool,
  toolFieldVerification,
  type ToolFieldVerificationOptions,
} from '../../../src/index.js';
import { mock } from '../../../src/llm-providers.js';
import { recordRun, assessAnswer } from '../../../src/observe.js';
import { routeVerification } from '../../../src/answer-validation/verification/index.js';
import { verificationPin } from '../../../src/answer-validation/verification/pin.js';
import {
  executeAnswerValidation,
  resolveAnswerValidation,
} from '../../../src/answer-validation/validate.js';
import type { AnswerToolCallsView } from '../../../src/answer-validation/types.js';

const values = { station: 'F.01', samples: 0, depth_m: -0.2 };
const receipt = { revision: 'r7', occurrence: 'a', values };
const policy: ToolFieldVerificationOptions = {
  task: 'reading',
  revision: receipt.revision,
  fields: [
    { key: 'station', kind: 'text' },
    { key: 'samples', kind: 'count', from: 'reading' },
    { key: 'depth_m', kind: 'measurement' },
  ],
  source: { mode: 'tool', name: 'read' },
  allowed: () => true,
  read: () => receipt,
};
const call = { name: 'read', callId: receipt.occurrence, outcome: 'ok' } as const;
const run: AnswerToolCallsView = { complete: true, calls: [call] };
const parent = { mode: 'parent', occurrence: receipt.occurrence } as const;
const child: AnswerToolCallsView = { complete: true, calls: [] };
const config = (update: Partial<ToolFieldVerificationOptions> = {}) =>
  resolveAnswerValidation(routeVerification(toolFieldVerification({ ...policy, ...update })));

async function check(
  update: Partial<ToolFieldVerificationOptions> = {},
  candidate: unknown = values,
  toolCalls = run,
) {
  const result = await executeAnswerValidation(
    JSON.stringify(candidate),
    { parse: (value) => value },
    config(update),
    undefined,
    { conversationId: 'now' },
    undefined,
    toolCalls,
  );
  return result.report;
}

describe('tool field verification', () => {
  it('chooses exact typed checks independently of the candidate and reads once', async () => {
    const read = vi.fn(policy.read);
    const report = await check({ read });
    expect(report.status).toBe('passed');
    expect(report.checks.map((c) => c.id)).toEqual([
      'station:tool-text@1',
      'samples:tool-count@1',
      'depth_m:tool-measurement@1',
    ]);
    expect(read).toHaveBeenCalledTimes(1);
    expect(read.mock.calls[0][0]).toBe(call.callId);
    expect(JSON.stringify(report)).not.toContain('F.01');
    const wrong = await check({}, { station: 'f.01', samples: '0', depth_m: 0.2 });
    expect(wrong.failed).toBe(3);
    const missing = await check({}, { station: values.station });
    expect(missing.status).toBe('unverified');
    expect(missing.unverifiedRequiredPaths).toEqual(['/samples', '/depth_m']);
  });

  it('requires a claim for same-named user fields, including a served plan without a target', async () => {
    const fields = [
      { key: 'target-argument', kind: 'text' },
      { key: 'target-returned', kind: 'text' },
    ] as const;
    for (const projection of [undefined, 'served'] as const) {
      const read = vi.fn(policy.read);
      const report = await check({ fields, projection, read }, {});
      expect(read).not.toHaveBeenCalled();
      expect(report.checks.map((row) => row.reason)).toEqual(['missing-claim', 'missing-claim']);
      expect(report.status).toBe('unverified');
    }
  });

  it('leaves an answer with a field no requirement names unverified, without naming it', async () => {
    const extra = await check({}, { ...values, note: 'Station B flooded.' });
    expect(extra.status).toBe('unverified');
    expect(extra.checks.at(-1)).toEqual({
      id: 'verification:undeclared-field',
      disposition: 'unreachable',
      reason: 'undeclared-field',
    });
    // Every declared field still has its own verdict; the key and its text stay out.
    expect(extra.checks.filter((c) => c.disposition === 'checked-pass')).toHaveLength(3);
    expect(JSON.stringify(extra)).not.toContain('note');
    expect(JSON.stringify(extra)).not.toContain('flooded');
    expect((await check()).checks.map((c) => c.reason)).not.toContain('undeclared-field');
  });

  it('counts a field the base policy compared as declared', async () => {
    const report = (base: 'checked-pass' | 'unreachable', path = '/note') =>
      executeAnswerValidation(
        JSON.stringify({ ...values, note: 'Checked elsewhere.' }),
        { parse: (value) => value },
        resolveAnswerValidation(
          routeVerification({
            ...toolFieldVerification(policy),
            base: {
              id: 'host',
              version: '1',
              mode: 'enforce',
              validate: () => ({ checks: [{ id: 'host:note', path, disposition: base }] }),
            },
          }),
        ),
        undefined,
        { conversationId: 'now' },
        undefined,
        run,
      );
    expect((await report('checked-pass')).report.status).toBe('passed');
    const unchecked = (await report('unreachable')).report;
    expect(unchecked.status).toBe('unverified');
    expect(unchecked.checks.map((c) => c.reason)).toContain('undeclared-field');
    // A check inside the field says nothing about the rest of it.
    const inside = (await report('checked-pass', '/note/0')).report;
    expect(inside.checks.map((c) => c.reason)).toContain('undeclared-field');
  });

  it('cannot close over an answer that is not a plain object', async () => {
    for (const candidate of [[values], 'F.01', 7, null]) {
      const report = await check({}, candidate);
      expect(report.status).toBe('unverified');
      expect(report.checks.map((c) => c.reason)).toContain('undeclared-field');
    }
  });

  it('keeps an open plan open and gives a closed plan its own pin', async () => {
    const plan = toolFieldVerification(policy);
    expect(plan.closed).toBe(true);
    const pinOf = (setup: typeof plan) =>
      verificationPin(resolveAnswerValidation(routeVerification(setup)));
    const { closed: _closed, ...open } = plan;
    expect(pinOf(plan)).not.toEqual(pinOf(open));
    expect(pinOf({ ...open, closed: false })).toEqual(pinOf(open));
    expect(() => routeVerification({ ...open, closed: 'yes' as never })).toThrow(/closed/);
    const result = await executeAnswerValidation(
      JSON.stringify({ ...values, note: 'Unchecked.' }),
      { parse: (value) => value },
      resolveAnswerValidation(routeVerification(open)),
      undefined,
      { conversationId: 'now' },
      undefined,
      run,
    );
    expect(result.report.status).toBe('passed');
  });

  it('never accepts a malformed reference, even when it matches exactly', async () => {
    for (const bad of [
      { station: ' ' },
      { samples: 1.5 },
      { samples: -1 },
      { samples: Number.MAX_SAFE_INTEGER + 1 },
      { depth_m: '-0.2' },
    ]) {
      const data = { ...values, ...bad };
      expect((await check({ read: () => ({ ...receipt, values: data }) }, data)).status).toBe(
        'unverified',
      );
    }
  });
  it('needs one current successful tool occurrence with a unique ID', async () => {
    const read = vi.fn(policy.read);
    for (const calls of [
      [],
      [call, call],
      [call, { ...call, callId: 'b' }],
      [call, { ...call, name: 'other' }],
      [{ ...call, outcome: 'error' }],
      [{ ...call, outcome: 'not-run' }],
    ] as const) {
      expect((await check({ read }, values, { complete: true, calls })).status).toBe('unverified');
    }
    expect((await check({ read }, values, { ...run, complete: false })).status).toBe('unverified');
    expect((await check({ read, source: parent })).status).toBe('unverified');
    expect(read).not.toHaveBeenCalled();
    expect((await check({ read, source: parent }, values, child)).status).toBe('passed');
  });
  it('rejects stale, withdrawn, missing and foreign reads', async () => {
    for (const result of [
      undefined,
      { ...receipt, revision: 'r0' },
      { ...receipt, occurrence: 'b' },
      { ...receipt, values: {} },
    ]) {
      expect((await check({ read: () => result })).status).toBe('unverified');
    }
    const read = vi.fn(policy.read);
    await check({ allowed: (id) => !id, read });
    expect(read).not.toHaveBeenCalled();
    let allowed = true;
    const revoked = await check({
      allowed: () => allowed,
      read: async () => {
        allowed = false;
        return receipt;
      },
    });
    expect(revoked.checked).toBe(0);
  });
  it('rejects duplicate field names, unknown comparators and malformed plans', () => {
    for (const fields of [
      [],
      [policy.fields[0], policy.fields[0]],
      [{ key: 'a/b', kind: 'text' }],
      [{ key: 'name', kind: 'auto' }],
    ]) {
      expect(() => config({ fields: fields as ToolFieldVerificationOptions['fields'] })).toThrow();
    }
    expect(verificationPin(config({ source: parent }))).not.toBe(
      verificationPin(config({ source: { ...parent, occurrence: 'b' } })),
    );
  });
  it('refuses accessor fields, dynamic grants, oversized and unscoped references without reading getters', async () => {
    const getter = vi.fn(() => true);
    expect(() =>
      toolFieldVerification({
        ...policy,
        get allowed() {
          getter();
          return policy.allowed;
        },
      }),
    ).toThrow();
    expect(() =>
      config({
        source: {
          mode: 'tool',
          get name() {
            getter();
            return call.name;
          },
        },
      }),
    ).toThrow();
    expect(() =>
      config({
        fields: [
          {
            key: 'count',
            get kind() {
              getter();
              return 'text' as const;
            },
          },
        ],
      }),
    ).toThrow();
    for (const invalid of [
      {
        ...values,
        get station() {
          getter();
          return 'F.01';
        },
      },
      { ...values, extra: 'x'.repeat(128 * 1024) },
      Object.create(values) as typeof values,
    ]) {
      const report = await check({ read: () => ({ ...receipt, values: invalid }) });
      expect(report.checked).toBe(0);
    }
    expect(getter).not.toHaveBeenCalled();
  });

  it('keeps repeated field types distinct and pins the source through later option edits', async () => {
    const source = { mode: 'tool' as const, name: 'read' };
    const fields = [
      { key: 'name', kind: 'text' as const },
      { key: 'code', kind: 'text' as const },
    ];
    const plan = toolFieldVerification({
      ...policy,
      source,
      fields,
      read: () => ({ ...receipt, values: { name: 'a', code: 'b' } }),
    });
    source.name = 'other';
    fields[0].key = 'code';
    expect(plan.routes).toHaveLength(1);
    const result = await executeAnswerValidation(
      '{"name":"a","code":"a"}',
      { parse: (value) => value },
      resolveAnswerValidation(routeVerification(plan)),
      undefined,
      { conversationId: 'now' },
      undefined,
      run,
    );
    expect(result.report.checks.map((c) => [c.path, c.disposition])).toEqual([
      ['/name', 'checked-pass'],
      ['/code', 'checked-fail'],
    ]);
  });

  it('matches the native call and refuses a later turn with no new tool read', async () => {
    const read = vi.fn(policy.read);
    const provider = mock({
      replies: [
        { toolCalls: [{ id: 'a', name: 'read', args: {} }] },
        { content: JSON.stringify(values) },
        { content: JSON.stringify(values) },
      ],
    });
    const agent = Agent.create({ model: 'offline', provider })
      .tool(
        defineTool({
          name: 'read',
          description: 'Read station',
          inputSchema: { type: 'object', properties: {} },
          execute: () => values,
        }),
      )
      .outputSchema({ parse: (value) => value })
      .answerVerification(toolFieldVerification({ ...policy, read }))
      .build();
    try {
      await agent.run('Check the station.');
      expect(agent.answerValidation()?.status).toBe('passed');
      await agent.run('Is that still true?');
      expect(agent.answerValidation()?.status).toBe('unverified');
      expect(read).toHaveBeenCalledTimes(1);
    } finally {
      await agent.shutdown();
    }
  });

  it('replays a distinct native stage per field without rereading and never carries a read to the next validation', async () => {
    let issued = true;
    const read = vi.fn(() => (issued ? receipt : undefined));
    const provider = mock({ respond: () => JSON.stringify(values) });
    const agent = Agent.create({ model: 'offline', provider })
      .outputSchema({ parse: (value) => value })
      .answerVerification(toolFieldVerification({ ...policy, source: parent, read }))
      .build();
    const rec = recordRun(agent);
    try {
      await agent.run('Where and how deep?');
      const saved = JSON.parse(JSON.stringify(rec.toRecording()));
      rec.stop();
      issued = false;
      expect(assessAnswer(saved)).toEqual(await agent.assessment());
      const final = saved.snapshot.subflowResults.final;
      expect(
        final.treeContext.history.slice(1, 4).map((step: { stageId: string }) => step.stageId),
      ).toEqual(['final/stand-verifier-1', 'final/stand-verifier-2', 'final/stand-verifier-3']);
      expect(saved.snapshot.sharedState.answerValidation.status).toBe('passed');
      expect(saved.snapshot.sharedState.answerValidation.toolFieldSource).toBe('parent-read');
      expect(read).toHaveBeenCalledTimes(1);
      await agent.run('What about now?');
      expect(agent.answerValidation()?.status).toBe('unverified');
      expect(read).toHaveBeenCalledTimes(2);
    } finally {
      rec.stop();
      await agent.shutdown();
    }
  });
});

it('pins the confirmed question and meaning before the first call', () => {
  const pin = (where: string[], nothingFound: boolean) => {
    const fields: ToolFieldVerificationOptions['fields'] = [
      { key: 'found', kind: 'boolean', from: 'search', asked: where, nothingFound },
    ];
    const plan = toolFieldVerification({ ...policy, fields });
    return verificationPin(resolveAnswerValidation(routeVerification(plan)));
  };
  expect(pin(['A'], false)).not.toBe(pin(['B'], false));
  expect(pin(['A'], false)).not.toBe(pin(['A'], true));
});

it.each([parent, policy.source])('keeps the approved reader and comparator together', (source) => {
  const selected = toolFieldVerification({ ...policy, source });
  expect(() => routeVerification({ ...selected, admit: () => true })).toThrow(
    /plan cannot be changed/,
  );
  expect(() =>
    routeVerification({
      ...selected,
      verifiers: selected.verifiers.map((v) => ({ ...v, shows: 'no-disagreement' as const })),
    }),
  ).toThrow(/plan cannot be changed/);
});
