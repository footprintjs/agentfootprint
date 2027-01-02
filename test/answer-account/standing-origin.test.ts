import { expect, it } from 'vitest';
import { Agent, defineTool } from '../../src/index.js';
import { mock } from '../../src/llm-providers.js';
import { accountForAnswer, assessAnswer, recordRun } from '../../src/observe.js';
import type { Recording } from '../../src/recorders/observability/recordRun.js';

const endType = 'agentfootprint.agent.turn_end';
const legacy = {
  assessment: 'unrefuted',
  standing: 'consistent',
  reasons: [],
  checked: [{ layer: 3, check: 'tool-coverage', ran: 1, of: 1 }],
};
const original = { ruleVersion: 1, standing: 'consistent', assessment: 'unrefuted' };
const other = { ...legacy, assessment: 'known', standing: 'known' };

async function lookup() {
  const agent = Agent.create({
    provider: mock({
      replies: [
        { toolCalls: [{ id: 'c1', name: 'lookup', args: {} }] },
        { content: 'The reading is 7.' },
      ],
    }),
    model: 'mock',
  })
    .tool(
      defineTool({
        name: 'lookup',
        description: 'Read the sample.',
        inputSchema: { type: 'object', properties: {} },
        execute: () => ({ content: '[7]', effects: [] }),
      }),
    )
    .answerLayer()
    .build();
  const recorder = recordRun(agent);
  try {
    await agent.run({ message: 'What was the reading?' });
    const recording = JSON.parse(JSON.stringify(recorder.toRecording())) as Recording;
    const end = recording.events.find((e) => e.type === endType);
    if (end?.meta.rootTurn !== true) throw new Error('Expected a root terminal.');
    return { recording, end };
  } finally {
    recorder.stop();
  }
}

it('preserves the old label alongside the current rule in both readers of a saved lookup', async () => {
  const { recording, end } = await lookup();
  expect(accountForAnswer(recording).facts.standing).toMatchObject({
    value: 'not-assessed',
    ruleVersion: 2,
  });
  expect(accountForAnswer(recording).facts.standing).not.toHaveProperty('original');
  Object.assign(end.payload, { answerAssessment: legacy });
  const before = JSON.stringify(recording);
  expect(assessAnswer(recording)).toMatchObject({
    ruleVersion: 2,
    standing: 'not-assessed',
    original,
  });
  const account = accountForAnswer(recording);
  expect(account.facts.standing).toMatchObject({
    value: 'not-assessed',
    ruleVersion: 2,
    status: 'not-applicable',
    original,
  });
  expect(account.rows.find((r) => r.id === 'how-sure')?.lines[0].template.id).toBe(
    'howSure.standing.notAssessed',
  );
  expect(JSON.stringify(recording)).toBe(before);
});

it.each(['foreign', 'mounted'])(
  'ignores a later %s terminal even with a valid label',
  async (kind) => {
    const { recording, end } = await lookup();
    Object.assign(end.payload, { answerAssessment: legacy });
    const extra = structuredClone(end);
    Object.assign(extra.payload, { answerAssessment: other });
    Object.assign(
      extra.meta,
      kind === 'foreign' ? { runId: 'other' } : { mountedTurn: true, rootTurn: undefined },
    );
    const mixed = { ...recording, events: [...recording.events, extra] };
    expect(assessAnswer(mixed).original).toEqual(original);
    expect(accountForAnswer(mixed).facts.standing).toMatchObject({ original });
  },
);

it('suppresses ambiguous duplicate roots and never substitutes an earlier decision', async () => {
  const { recording, end } = await lookup();
  Object.assign(end.payload, { answerAssessment: legacy });
  const extra = structuredClone(end);
  Object.assign(extra.payload, { answerAssessment: other });
  const mixed = { ...recording, events: [...recording.events, extra] };
  expect(assessAnswer(mixed)).not.toHaveProperty('original');
  expect(accountForAnswer(mixed).facts.standing).not.toHaveProperty('original');
  Object.assign(extra.payload, { answerAssessment: undefined });
  expect(assessAnswer(mixed)).not.toHaveProperty('original');
  expect(accountForAnswer(mixed).facts.standing).not.toHaveProperty('original');
});

it('never adopts an unbound terminal or an earlier decision after a new turn starts', () => {
  const end = { type: endType, payload: { answerAssessment: legacy }, meta: { runId: 'old' } };
  const current = { type: 'agentfootprint.agent.turn_start', payload: {}, meta: { runId: 'new' } };
  const snapshot = { sharedState: { history: [] } };
  expect(assessAnswer({ snapshot, events: [end, current] })).not.toHaveProperty('original');
  expect(assessAnswer({ snapshot, events: [current, end] })).not.toHaveProperty('original');
  expect(
    assessAnswer({ snapshot, events: [end, { ...end, meta: current.meta }] }),
  ).not.toHaveProperty('original');
});

it('prefers one explicit root to nested unmarked terminals of the same run', async () => {
  const { recording, end } = await lookup();
  Object.assign(end.payload, { answerAssessment: legacy });
  const nested = structuredClone(end);
  Object.assign(nested.payload, { answerAssessment: other });
  Object.assign(nested.meta, { rootTurn: undefined });
  const mixed = { ...recording, events: [...recording.events, nested] };
  expect(assessAnswer(mixed).original).toEqual(original);
  expect(accountForAnswer(mixed).facts.standing).toMatchObject({ original });
  Object.assign(end.payload, { answerAssessment: undefined });
  expect(assessAnswer(mixed)).not.toHaveProperty('original');
  expect(accountForAnswer(mixed).facts.standing).not.toHaveProperty('original');
});

it('refuses oversized lists and conflicting or malformed owner metadata', () => {
  const end = { type: endType, payload: { answerAssessment: legacy }, meta: { runId: 'owner' } };
  const snapshot = { sharedState: { history: [], answerAssessment: other } };
  const start = { type: 'agentfootprint.agent.turn_start', payload: {}, meta: {} };
  const unread = { type: 'agentfootprint.agent.run_configured', payload: {}, meta: { runId: 4 } };
  const middle = { type: 'agentfootprint.agent.route_decided', payload: {} };
  const prefix = Array.from({ length: 4095 }, () => middle);
  expect(assessAnswer({ snapshot, events: [...prefix, end] }).original).toEqual(original);
  expect(assessAnswer({ snapshot, events: [...prefix, middle, end] })).not.toHaveProperty(
    'original',
  );
  expect(assessAnswer({ snapshot, events: [start, end] })).not.toHaveProperty('original');
  expect(assessAnswer({ snapshot, events: [unread, end] })).not.toHaveProperty('original');
  expect(assessAnswer({ snapshot, events: [middle] })).not.toHaveProperty('original');
});
