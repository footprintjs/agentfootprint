import { describe, expect, it, vi } from 'vitest';
import { Agent, defineTool, servedAt } from '../../../../src/index.js';
import { mock } from '../../../../src/llm-providers.js';
import { requestOnlyMessages } from '../../../../src/core/agent/stages/callLLM/requestOnly.js';
import { EVIDENCE_RECOVERY_PREFIX } from '../../../../src/core/agent/evidence/recovery.js';
import { findingsContext } from '../../../../src/core/agent/findings/context.js';
import { standingRowsFrom } from '../../../../src/core/agent/findings/ledger.js';
import { FINDINGS_DATA_FRAME_PREFIX as prefix } from '../../../../src/lib/saidByPerson.js';
import type { LLMMessage, LLMRequest } from '../../../../src/provider-contract/types.js';
import { rewriteKey, stripKey } from '../../../helpers/savedRecordDamage.js';

const parse = (text: string) => JSON.parse(text.slice(prefix.length));
const result: LLMMessage = { role: 'tool', toolCallId: 'read', content: '{"count":72}' };
const flags = { unsupported: { values: [{ value: '75', shape: 'number' }] } };
const note = (value: unknown, predicate = 'count') => ({
  subject: { kind: 'sample', id: 'first' },
  predicate,
  value,
});
const row = (value: unknown, id = 'read') =>
  standingRowsFrom(
    [{ toolCallId: id, result: result.content, toolName: 'lookup' }],
    {
      previous: [
        {
          toolCallId: id,
          standing: 'fact',
          assertions: [note(value), note(175, 'total'), note(false, 'failed')],
        },
      ],
    },
    'answer',
    2,
  );

describe('revision view of model declarations', () => {
  it.each(
    [
      75,
      '75',
      '75.00°F',
      '75ms',
      '73–75',
      '7.5e1',
      '12,75',
      [0, 75],
      { values: [72, { bad: 75 }] },
    ].map((value) => [value] as const),
  )('withholds a whole matched assertion (%j), preserving its unrelated siblings', (value) => {
    const ledger = row(value);
    const before = JSON.stringify(ledger);
    const data = parse(findingsContext([result], ledger, undefined, flags));
    expect(data.review).toMatchObject({ source: 'lexical-check', status: 'unsupported' });
    expect(data.data.facts[0].withheldAssertions).toBe(1);
    expect(data.data.facts[0].assertions.map((a: { value: unknown }) => a.value)).toEqual([
      175,
      false,
    ]);
    expect(JSON.stringify(ledger)).toBe(before);
    expect(parse(findingsContext([result], ledger)).data.facts[0].assertions[0].value).toEqual(
      value,
    );
  });
  it('keeps distinct quantities, identifiers, zero and booleans intact', () => {
    const value = ['srv-75x', '175', '75.1', '1.75', 'version-75.0.1', 0, false, null];
    expect(
      parse(findingsContext([result], row(value), undefined, flags)).data.facts[0].assertions[0]
        .value,
    ).toEqual(value);
  });
  it('reviews conflict witnesses and limits the UTF-8 frame even on a small budget', () => {
    for (const limit of [1024, 16384]) {
      const frame = findingsContext(
        [result, { ...result, toolCallId: 'other' }],
        [...row(75), ...row(72, 'other')],
        limit,
        flags,
      );
      expect(Buffer.byteLength(frame)).toBeLessThanOrEqual(limit);
      const parsed = parse(frame);
      expect(parsed.data.conflicts).toEqual([]);
      expect(parsed.omitted.conflicts).toBeGreaterThan(0);
      expect(frame).not.toContain('"value":75');
    }
  });
  it('never restores an assertion for a removed, ambiguous or non-result source', () => {
    for (const messages of [
      [],
      [result, result],
      [{ ...result, notDispatched: { pausedCall: { toolCallId: 'other', toolName: 'pause' } } }],
    ]) {
      const frame = findingsContext(messages, row('withdrawn-private'), undefined, flags);
      expect(parse(frame).data.facts).toEqual([]);
      expect(frame).not.toContain('withdrawn-private');
    }
  });
  it('cannot reattach a previous occurrence to a reused result id', () => {
    const key = [1, 2, 3, 4, 0] as const;
    const rows = row('old-only').map((entry) => ({ ...entry, callOccurrenceKey: key }));
    const read = (message: LLMMessage) => findingsContext([message], rows, undefined, flags);
    expect(read({ ...result, callOccurrenceKey: key })).toContain('old-only');
    expect(read({ ...result, callOccurrenceKey: [1, 2, 3, 5, 0] })).not.toContain('old-only');
    expect(read(result)).not.toContain('old-only');
  });
  it('withholds the entire note if its sole assertion is disputed', () => {
    const only = row(75).map((entry) => ({ ...entry, assertions: entry.assertions.slice(0, 1) }));
    const frame = findingsContext([result], only, undefined, flags);
    expect(parse(frame).data.facts).toEqual([]);
    expect(parse(frame).omitted.facts).toBe(1);
    expect(frame).not.toContain('75');
  });
  it('does not reissue withdrawn values through otherwise unrelated conflicts', () => {
    const frame = findingsContext(
      [result],
      [...row(72), ...row('secret-retired', 'old')],
      undefined,
      flags,
    );
    expect(frame).not.toContain('secret-retired');
    expect(parse(frame).data.facts[0].assertions[0].value).toBe(72);
  });
  it('recognizes whole identifiers across case and equivalent spellings', () => {
    const review = { unsupported: { values: [{ value: 'ef0101', shape: 'identifier' }] } };
    const frame = findingsContext([result], row('0xEF0101'), undefined, review);
    expect(frame).not.toContain('0xEF0101');
  });
  function liveFrame(evidenceUnsupported: unknown) {
    const scope = {
      evidenceRecovery: { instruction: EVIDENCE_RECOVERY_PREFIX + 'test', iteration: 4 },
      evidenceUnsupported,
    };
    const request = requestOnlyMessages(
      scope as unknown as Parameters<typeof requestOnlyMessages>[0],
      { hasEvidenceRecovery: true, hasFindingsLedger: true } as Parameters<
        typeof requestOnlyMessages
      >[1],
      {
        iteration: 4,
        committed: [result],
        messages: [result],
        ledger: row(75),
        registeredToolSchemas: [],
        withheld: null,
      },
    );
    return request[0]!.message.content;
  }
  it('requires explicit time-only feedback before treating an empty list as complete', () => {
    const get = vi.fn(() => []);
    for (const carrier of [
      'REDACTED',
      { values: [] },
      Object.defineProperty({}, 'values', { get }),
    ]) {
      const frame = liveFrame(carrier);
      expect(parse(frame).review.status).toBe('unavailable');
      expect(frame).not.toContain('75');
    }
    expect(get).not.toHaveBeenCalled();
    expect(parse(liveFrame({ timeOnly: true, values: [] })).data.facts[0].assertions[0].value).toBe(
      75,
    );
  });
  it('fails closed when flags or ledger are unavailable, without invoking hooks', () => {
    const get = vi.fn(() => 'hidden');
    for (const unsupported of [
      undefined,
      'redacted',
      { values: [{ value: 'redacted…', shape: 'identifier' }] },
      { values: [{ value: 'REDACTED', shape: 'number' }] },
      { values: [] },
      { values: [Object.defineProperty({}, 'value', { get })] },
    ]) {
      const frame = findingsContext([result], row('hidden'), undefined, { unsupported });
      expect(parse(frame).review.status).toBe('unavailable');
      expect(frame).not.toContain('hidden');
    }
    expect(get).not.toHaveBeenCalled();
  });
});

async function exercise(
  reactMode: 'dynamic' | 'dynamic-grouped',
  serve: 'ledger-only' | 'ledger-and-facts',
  draft = 'The count is 75.',
) {
  const requests: LLMRequest[] = [];
  const script = [
    {
      content: '',
      toolCalls: [{ id: 'read', name: 'lookup', args: { _findings: { basis: 'direct' } } }],
    },
    {
      content: '',
      toolCalls: [
        {
          id: 'next',
          name: 'detail',
          args: {
            _findings: {
              basis: 'direct',
              previous: [
                {
                  toolCallId: 'read',
                  standing: 'fact',
                  assertions: [note(75), note('ready', 'state')],
                },
              ],
            },
          },
        },
      ],
    },
    draft,
    'The count is 72.',
  ];
  const provider = mock({
    respond(request) {
      requests.push(JSON.parse(JSON.stringify(request)));
      return script[requests.length - 1]!;
    },
  });
  const build = Agent.create({ provider, model: 'mock', reactMode, maxIterations: 6 })
    .system('Report the result.')
    .inputsLayer({ declarationCorrection: 'once' })
    .findings({ answerAsk: 'quote-facts', argumentSources: true, serve })
    .namesAndNumbersFromEvidence({ posture: 'guard', minDigits: 2 });
  for (const name of ['lookup', 'detail'])
    build.tool(
      defineTool({
        name,
        description: name,
        inputSchema: { type: 'object', properties: {} },
        execute: () =>
          name === 'lookup' ? { count: 72, state: 'ready', internal: 'body-only' } : { ok: true },
      }),
    );
  const agent = build.build();
  await agent.run({ message: 'Check the count and detail.' });
  return { requests, agent, snapshot: agent.getSnapshot()! };
}

for (const mode of ['dynamic', 'dynamic-grouped'] as const)
  for (const serve of ['ledger-only', 'ledger-and-facts'] as const)
    it(`${mode} ${serve} preserves the record and rebuilds the guarded request without new grounds`, async () => {
      const { requests, snapshot, agent } = await exercise(mode, serve);
      expect(requests).toHaveLength(4);
      const frames = requests.map(
        (r) => r.messages.find((m) => m.content.startsWith(prefix))!.content,
      );
      expect(frames[2]).toContain('"value":75');
      expect(frames[3]).not.toContain('"value":75');
      expect(frames[3]).not.toContain('body-only');
      expect(parse(frames[3]!).data.facts[0].assertions).toEqual([
        expect.objectContaining({ value: 'ready' }),
      ]);
      expect(requests[3]!.systemPrompt).not.toContain('from the facts assertions or');
      expect(requests[3]!.systemPrompt).toContain('A flag does not prove');
      expect(
        requests[3]!.messages.find((m) => m.toolCallId === 'read')!.content.includes('body-only'),
      ).toBe(serve === 'ledger-and-facts');
      expect(JSON.stringify(agent.findings())).toContain('"value":75');
      const saved = (s: typeof snapshot) =>
        servedAt(s, 4)!.messages.requestOnly.find((m) => m.reason === 'findings-data')!.text;
      expect(saved(JSON.parse(JSON.stringify(snapshot)))).toBe(frames[3]);
      expect(saved(stripKey(snapshot, 'evidenceUnsupported'))).not.toContain('"value":75');
      expect(saved(rewriteKey(snapshot, 'findingsLedger', 'redacted'))).not.toContain('ready');
    });

it('does not reissue the thirteenth unsupported note after Route caps its carrier at twelve', async () => {
  const draft = [...Array.from({ length: 12 }, (_, i) => 1000 + i), 75].join(' ');
  const { requests, snapshot } = await exercise('dynamic', 'ledger-and-facts', draft);
  const frame = requests[3]!.messages.find((m) => m.content.startsWith(prefix))!.content;
  expect(parse(frame).review.status).toBe('unavailable');
  expect(frame).not.toContain('"value":75');
  expect(
    servedAt(snapshot, 4)!.messages.requestOnly.find((m) => m.reason === 'findings-data')!.text,
  ).toBe(frame);
});
