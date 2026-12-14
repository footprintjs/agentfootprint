import { describe, expect, it } from 'vitest';
import { toWireJson } from '../../src/lib/wireJson.js';
import { sha256Hex } from '../../src/lib/sha256.js';
import type { Recording } from '../../src/observe.js';
import {
  AccountEvidenceTooLarge,
  createAccountCapture,
  accountEvidenceOf,
  readAccountEvidence,
} from '../../src/recorders/observability/accountEvidence.js';
import { MAX_BYTES, MAX_EVENTS } from '../../src/recorders/observability/accountEvidence/fields.js';

function event(kind: string, payload: Record<string, unknown> = {}) {
  return {
    type: 'agentfootprint.' + kind,
    meta: { runId: 'agent', runtimeStageId: 'unit#0' },
    payload,
  };
}

function timeline() {
  return [
    event('agent.run_configured'),
    event('agent.turn_start', { userPrompt: 'Question' }),
    event('agent.turn_end', { finalContent: 'Answer' }),
  ];
}

function snapshot() {
  return {
    runId: 'engine',
    recorders: [],
    initialState: {},
    sharedState: { history: [], turnNumber: 1 },
  };
}

/** Synthetic delivery controls. Real producer/reader parity lives in incremental.test. */
function project(events = timeline(), state: unknown = snapshot()) {
  const capture = createAccountCapture();
  for (const item of events) capture.push(item);
  const handed = capture.bind(
    { events, snapshot: state, structure: {} } as unknown as Recording,
    0,
  );
  return accountEvidenceOf(handed);
}

describe('compact answer evidence eligibility', () => {
  it('keeps the event and executor IDs separate, denying an unrelated ticket', () => {
    const evidence = project()!;
    expect(evidence.ownerRunId).toBe('agent');
    expect(readAccountEvidence(evidence, 'engine', 'agent')?.events[0]?.meta.runId).toBe('agent');
    expect(readAccountEvidence(evidence, 'engine', 'engine')).toBeDefined();
    expect(readAccountEvidence(evidence, 'engine', 'different')).toBeUndefined();
    expect(readAccountEvidence(evidence, 'agent', 'agent')).toBeUndefined();
  });

  it('groups only adjacent equal stages and sessions and stores repeated facts once', () => {
    const [first, start, end] = timeline();
    const onStage = (sessionId: string) => ({
      ...event('context.injected', { slot: 'messages', source: 'tool-result', sourceId: 'call' }),
      meta: { runId: 'agent', runtimeStageId: 'compose#1', sessionId },
    });
    const trace = [first!, start!, onStage('A'), onStage('A'), onStage('B'), onStage('A'), end!];
    const evidence = project(trace)!;
    expect(evidence.groups.map(([stage, session, refs]) => [stage, session, refs.length])).toEqual([
      ['unit#0', null, 2],
      ['compose#1', 'A', 2],
      ['compose#1', 'B', 1],
      ['compose#1', 'A', 1],
      ['unit#0', null, 1],
    ]);
    expect(evidence.count).toBe(7);
    expect(evidence.facts).toHaveLength(4);
    expect(readAccountEvidence(evidence)?.events).toEqual(trace);
  });

  it('does not turn an unfinished turn, resumed leg or mixed history into an answer', () => {
    expect(project([])).toBeUndefined();
    expect(project(timeline().slice(1))).toBeUndefined();
    expect(project(timeline().slice(0, -1))).toBeUndefined();
    expect(project([...timeline(), ...timeline()])).toBeUndefined();
    const mixed = timeline();
    mixed[1]!.meta.runId = 'other';
    expect(project(mixed)).toBeUndefined();
    expect(project(timeline(), { ...snapshot(), initialState: { history: [] } })).toBeUndefined();
    expect(project(timeline(), { ...snapshot(), sharedState: { turnNumber: 1 } })).toBeUndefined();
    expect(project(timeline(), { ...snapshot(), recorders: undefined })).toBeUndefined();
  });

  it('requires original logs for source omissions, while retaining ordinary offers', () => {
    const withOmissions = (omissions: unknown[]) =>
      project(timeline(), {
        ...snapshot(),
        sharedState: { ...snapshot().sharedState, sourceConsultation: { omissions } },
      });
    expect(withOmissions([])).toBeDefined();
    expect(withOmissions([{ iteration: 1 }])).toBeUndefined();
    const legacy = timeline();
    legacy.splice(2, 0, event('stream.tool_end', { toolCallId: 'old-address' }));
    expect(project(legacy)).toBeUndefined();
  });

  it('observes before export and refuses a changed event, without invoking accessors', () => {
    const events = timeline();
    const capture = createAccountCapture();
    for (const item of events) capture.push(item);
    events[2]!.payload.finalContent = 'rewritten after delivery';
    const handed = capture.bind(
      { events, snapshot: snapshot(), structure: {} } as unknown as Recording,
      0,
    );
    expect(accountEvidenceOf(handed)).toBeUndefined();
    let reads = 0;
    events[2]!.payload = {
      get finalContent() {
        reads++;
        return 'Answer';
      },
    };
    expect(project(events)).toBeUndefined();
    expect(reads).toBe(0);
  });

  it('declines unsupported values instead of calling their serializers', () => {
    const events = timeline();
    let calls = 0;
    events[2]!.payload.answerAssessment = {
      toJSON() {
        calls++;
        return {};
      },
    };
    expect(project(events)).toBeUndefined();
    expect(calls).toBe(0);
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    events[2]!.payload.answerAssessment = cycle;
    expect(project(events)).toBeUndefined();
    events[2]!.payload.answerAssessment = 'x'.repeat(MAX_BYTES);
    expect(project(events)).toBeUndefined();
  });

  it('validates indices, owner and expanded bytes even after a fresh content digest', () => {
    const { digest, ...body } = project()!;
    const read = (patch: Record<string, unknown>) => {
      const row = { ...body, ...patch };
      const sum = sha256Hex(toWireJson(row));
      expect(sum).not.toBe(digest);
      return readAccountEvidence({ ...row, digest: sum }, 'engine', 'agent');
    };
    const groups = (indices: number[]) => [['unit#0', null, indices]];
    expect(read({ groups: groups([0, 2, 1]) })).toBeUndefined();
    expect(read({ groups: groups([0, 1]) })).toBeUndefined();
    expect(read({ ownerRunId: 'another' })).toBeUndefined();
    expect(read({ count: MAX_EVENTS + 1 })).toBeUndefined();
    const repeated = Array(10).fill(3);
    const facts = [
      ...body.facts,
      ['agentfootprint.permission.check', { rule: 'x'.repeat(900_000) }],
    ];
    expect(read({ facts, count: 13, groups: groups([0, 1, 2, ...repeated]) })).toBeUndefined();
  });
});

it('charges each expanded occurrence against the host ceiling, including UTF-8 content', () => {
  const events = timeline();
  events.splice(
    2,
    0,
    ...Array.from({ length: 500 }, () => event('agent.evidence_checked', { label: 'São Paulo' })),
  );
  const facts = project(events);
  const expanded = readAccountEvidence(facts);
  expect(expanded).toBeDefined();
  const exact = Buffer.byteLength(toWireJson(expanded));
  expect(readAccountEvidence(facts, 'engine', 'agent', exact)).toEqual(expanded);
  expect(() => readAccountEvidence(facts, 'engine', 'agent', exact - 1)).toThrow(
    AccountEvidenceTooLarge,
  );
});
