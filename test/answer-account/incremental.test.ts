/** Use the same public recording and account as the parts owner. No post-run
 * reconstruction of a missing turn, and no second set of answer rules. */
import { describe, expect, it } from 'vitest';
import { Agent, defineTool } from '../../src/index.js';
import { mock } from '../../src/llm-providers.js';
import { toWireJson } from '../../src/lib/wireJson.js';
import { recordRun, type RecordRunOptions } from '../../src/observe.js';
import { explainRecording } from '../../src/hosting/answerAccounts.js';
import {
  accountEvidenceOf,
  readAccountEvidence,
} from '../../src/recorders/observability/accountEvidence.js';
import { REDACTION_MARKER_ID } from '../../src/redaction/marker.js';

const enrolled = { accountEvidence: true };
const question = 'What is on each shelf?';
const declarations = { tools: { lookup: { rowsAt: 'items' } } };

async function record(
  options: RecordRunOptions,
  { calls = 3, redact = false, reuse = false, fail = false } = {},
) {
  const script = mock({
    chunkDelayMs: 0,
    replies: [
      ...Array.from({ length: calls - 1 }, (_, shelf) => ({
        toolCalls: [{ id: reuse ? 'repeated' : 'shelf-' + shelf, name: 'lookup', args: { shelf } }],
      })),
      'See the results.',
    ],
  });
  const agent = Agent.create({
    model: 'mock',
    maxIterations: calls + 1,
    provider: { name: script.name, complete: (request, hooks) => script.complete(request, hooks) },
    ...(redact && { redact: { fields: { middlewareDecisions: ['*.rule'] } } }),
  })
    .system('The system instruction itself must not be copied.')
    .tool(
      defineTool({
        name: 'lookup',
        description: 'Count shelf items.',
        inputSchema: { type: 'object', properties: { shelf: { type: 'integer' } } },
        execute: () => {
          if (fail) throw new Error('Read failed');
          return { items: [{ item: 'box' }, { item: 'bag' }] };
        },
      }),
    )
    .build();
  const rec = recordRun(agent, options);
  try {
    expect(accountEvidenceOf(rec.toRecording())).toBeUndefined();
    await agent.run(question);
    rec.stop();
    return rec.toRecording();
  } finally {
    rec.stop();
    await agent.shutdown();
  }
}

describe('incremental answer inputs from a real run', () => {
  it.each([{ reuse: true }, { fail: true }, { calls: 20 }])(
    'keeps every event address, verdict and shown leaf under fresh declarations %j',
    async (settings) => {
      const recording = await record(enrolled, settings);
      const data = JSON.parse(toWireJson(recording));
      const evidence = accountEvidenceOf(recording, data);
      expect(evidence).toBeDefined();
      const text = toWireJson(evidence);
      expect(text).not.toContain('The system instruction itself');
      expect(text).not.toContain('subflowResults');
      expect(text).not.toContain('commitLog');
      const restored = readAccountEvidence(JSON.parse(text), data.snapshot.runId);
      expect(restored?.events).toHaveLength(recording.events.length);
      const runId = recording.events[0]!.meta.runId;
      const left = explainRecording({ data, runId }, {});
      const right = explainRecording({ data, runId }, declarations);
      expect(left?.account.answer.status).toBe('recorded');
      expect(right?.account.answer.status).toBe('recorded');
      if (!settings.fail) expect(left).not.toEqual(right);
      expect(explainRecording({ data: restored, runId }, {})).toStrictEqual(left);
      expect(explainRecording({ data: restored, runId }, declarations)).toStrictEqual(right);
    },
  );

  it('keeps the tool display name and framework warning out of the model answer', async () => {
    const provider = mock({
      chunkDelayMs: 0,
      replies: [
        { toolCalls: [{ id: 'one', name: 'submit_request', args: {} }] },
        { content: 'The request was received.' },
      ],
    });
    const agent = Agent.create({ model: 'mock', provider })
      .tool(
        defineTool({
          name: 'submit_request',
          displayName: 'Request submission',
          description: 'Submit a request.',
          inputSchema: { type: 'object', properties: {} },
          execute: () => ({ content: 'Request received.', effects: [], status: 'pending' }),
        }),
      )
      .answerLayer({ standingLine: true })
      .build();
    const rec = recordRun(agent, enrolled);
    try {
      const final = await agent.run('Submit the request.');
      const recording = rec.toRecording();
      const full = explainRecording({ data: toWireJson(recording) }, {});
      expect(full?.account.answer.value).toEqual('The request was received.');
      const block = full?.account.facts.limitsBlock;
      expect(block?.source).toBe('library');
      expect(block?.value).toContain('Request submission');
      expect(final).toContain(block!.value);
      const restored = readAccountEvidence(accountEvidenceOf(recording));
      expect(explainRecording({ data: restored }, {})).toStrictEqual(full);
    } finally {
      rec.stop();
      await agent.shutdown();
    }
  });

  it('keeps the default wire shape and never enrolls a copy or a host-supplied property', async () => {
    const original = await record({});
    expect(accountEvidenceOf(original)).toBeUndefined();
    const opted = await record(enrolled);
    expect(Object.keys(opted)).toEqual(Object.keys(original));
    const evidence = accountEvidenceOf(opted);
    expect(evidence).toBeDefined();
    expect(accountEvidenceOf({ ...opted, accountEvidence: evidence })).toBeUndefined();
    expect(accountEvidenceOf({ ...opted }, opted)).toBeUndefined();
    expect(accountEvidenceOf(opted, original)).toBeUndefined();
  });

  it('rejects a dropped tail or redaction without changing the ordinary recorder', async () => {
    const truncated = await record({ ...enrolled, maxEvents: 2 });
    expect(truncated.events.length).toBeGreaterThan(0);
    expect(accountEvidenceOf(truncated)).toBeUndefined();
    const redacted = await record(enrolled, { redact: true });
    expect(toWireJson(redacted)).toContain(REDACTION_MARKER_ID);
    expect(accountEvidenceOf(redacted)).toBeUndefined();
  });

  it('compares the detached filing bytes with the admitted event and state inputs', async () => {
    const recording = await record(enrolled);
    const issued = accountEvidenceOf(recording)!;
    expect(Object.isFrozen(issued)).toBe(true);
    const detached = () => JSON.parse(toWireJson(recording));
    const rerouted = detached();
    rerouted.events[0].meta.runId = 'unrelated';
    expect(accountEvidenceOf(recording, rerouted)).toBeUndefined();
    const changed = detached();
    changed.snapshot.sharedState.history.shift();
    expect(accountEvidenceOf(recording, changed)).toBeUndefined();
    const masked = detached();
    masked.snapshot.recorders.push({ id: REDACTION_MARKER_ID });
    expect(accountEvidenceOf(recording, masked)).toBeUndefined();
    expect(accountEvidenceOf(recording, detached())).toEqual(issued);
    // A recording exposes the timeline by reference. A later edit must not
    // rewrite what the subscribed producer actually observed.
    const prompt = recording.events.find((e) => e.type === 'agentfootprint.agent.turn_start')!;
    Object.assign(prompt.payload, { userPrompt: 'changed' });
    expect(accountEvidenceOf(recording)).toBeUndefined();
    expect(toWireJson(issued.facts)).toContain(question);
  });

  it('will not quietly reconstruct a missing, damaged or foreign answer', async () => {
    const evidence = accountEvidenceOf(await record(enrolled))!;
    expect(readAccountEvidence(evidence, evidence.runId, evidence.ownerRunId)).toBeDefined();
    expect(readAccountEvidence(evidence, 'other')).toBeUndefined();
    expect(readAccountEvidence(evidence, evidence.runId, 'other')).toBeUndefined();
    expect(readAccountEvidence({ ...evidence, version: 3 })).toBeUndefined();
    // An earlier version is not damage: the caller reads the whole recording.
    expect(readAccountEvidence({ ...evidence, version: 1 })).toBe('outdated');
    expect(readAccountEvidence({ ...evidence, version: 0 })).toBeUndefined();
    expect(readAccountEvidence({ ...evidence, groups: evidence.groups.slice(1) })).toBeUndefined();
    expect(
      readAccountEvidence({ ...evidence, sharedState: { ...evidence.sharedState, history: [] } }),
    ).toBeUndefined();
    expect(readAccountEvidence({ ...evidence, extra: true })).toBeUndefined();
    let touched = 0;
    expect(
      readAccountEvidence({
        ...evidence,
        get facts() {
          touched++;
          return [];
        },
      }),
    ).toBeUndefined();
    expect(touched).toBe(0);
  });
});
