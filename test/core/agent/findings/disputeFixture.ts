import { expect } from 'vitest';
import { Agent, defineTool } from '../../../../src/index.js';
import { FINDINGS_DATA_FRAME_PREFIX as prefix } from '../../../../src/lib/saidByPerson.js';
import type { LLMRequest, LLMResponse } from '../../../../src/provider-contract/types.js';

const message = 'Check the count and detail.';
const draft = { content: 'The count is 75.' };
const note = (predicate: string, value: unknown) => ({
  subject: { kind: 'sample', id: 'first' },
  predicate,
  value,
});
const tool = (id: string, name: string, extra = {}) => ({
  toolCalls: [{ id, name, args: { _findings: { basis: 'direct', ...extra } } }],
});
const first = [
  tool('read', 'lookup'),
  tool('next', 'detail', {
    previous: [
      {
        toolCallId: 'read',
        standing: 'fact',
        assertions: [note('count', 75), note('state', 'ready')],
      },
    ],
  }),
  draft,
];
const confirm = tool('again', 'confirm');
const wire = (request: LLMRequest) =>
  request.messages.find((m) => m.content.startsWith(prefix))!.content;

function setup(
  replies: readonly Partial<LLMResponse>[],
  reactMode: 'dynamic' | 'dynamic-grouped',
  serve: 'ledger-only' | 'ledger-and-facts' = 'ledger-and-facts',
  posture: 'guard' | 'rails' | 'assist' = 'rails',
  confirmation: object = { ok: true },
  resultsOnly = false,
  bare = false,
  maxIterations = 7,
) {
  const requests: LLMRequest[] = [];
  const tools: string[] = [];
  const provider = {
    name: 'scripted',
    async complete(request: LLMRequest): Promise<LLMResponse> {
      const reply = replies[requests.length];
      requests.push(JSON.parse(JSON.stringify(request)));
      if (!reply) throw new Error('Interrupted');
      return { content: '', toolCalls: [], usage: { input: 1, output: 1 }, ...reply };
    },
  };
  const build = Agent.create({ provider, model: 'mock', reactMode, maxIterations }).system(
    'Report the result.',
  );
  if (bare)
    build
      .findings({ answerAsk: 'quote-facts', serve })
      .namesAndNumbersFromEvidence({ posture, minDigits: 2 });
  else if (resultsOnly) build.resultsLayer();
  else
    build
      .inputsLayer({ declarationCorrection: 'once' })
      .findings({ answerAsk: 'quote-facts', argumentSources: true, serve })
      .namesAndNumbersFromEvidence({ posture, minDigits: 2 });
  for (const name of ['lookup', 'detail', 'confirm'])
    build.tool(
      defineTool({
        name,
        description: name,
        inputSchema: { type: 'object', properties: {} },
        execute() {
          tools.push(name);
          if (name === 'lookup') return { count: 72, state: 'ready' };
          return name === 'confirm' ? confirmation : { ok: true };
        },
      }),
    );
  const agent = build.build();
  return { agent, requests, tools };
}

function guarded(frame: string) {
  const data = JSON.parse(frame.slice(prefix.length));
  expect(data.review?.status).toBe('unsupported');
  expect(data.data.facts[0].assertions).toEqual([expect.objectContaining({ value: 'ready' })]);
  expect(data.data.facts[0].withheldAssertions).toBe(1);
  expect(frame).not.toContain('"value":75');
}

export { message, draft, note, tool, first, confirm, wire, setup, guarded };
