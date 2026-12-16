/** The captured projection must hold every committed state key the account
 * reads. Two guards, both on real runs: the account from the projection equals
 * the account from the whole recording, and removing any state key the
 * projection leaves out does not change the whole recording's account. */
import { describe, expect, it, vi } from 'vitest';
import { Agent, defineRAG, defineTool } from '../../src/index.js';
import { mock } from '../../src/llm-providers.js';
import { toWireJson } from '../../src/lib/wireJson.js';
import { recordRun } from '../../src/observe.js';
import { explainRecording } from '../../src/hosting/answerAccounts.js';
import { InMemoryStore } from '../../src/memory/store/InMemoryStore.js';
import {
  accountEvidenceOf,
  readAccountEvidence,
} from '../../src/recorders/observability/accountEvidence.js';
import { archivedAccount } from '../../src/recorders/observability/accountEvidence/archive.js';
import { ACCOUNT_STATE_KEYS } from '../../src/recorders/observability/accountEvidence/fields.js';

const reply = 'Here is the general guidance.';
const candidate = {
  id: 'reference',
  score: 0.3,
  entry: {
    id: 'reference',
    value: { role: 'user', content: 'passage' },
    updatedAt: 1,
    lastAccessedAt: 1,
  },
};
const acknowledge = defineTool({
  name: 'acknowledge',
  description: 'Acknowledge.',
  inputSchema: { type: 'object', properties: {} },
  execute: () => 'Acknowledged',
});

type Search = 'timeout' | 'below the score floor' | 'none';
type Mode = 'dynamic' | 'dynamic-grouped' | 'dynamic-whole-pass' | undefined;

async function record(search: Search, reactMode: Mode) {
  let call = 0;
  const provider = mock({
    respond: () =>
      ++call === 1
        ? { content: '', toolCalls: [{ id: 'a1', name: 'acknowledge', args: {} }] }
        : { content: reply, toolCalls: [] },
  });
  let builder = Agent.create({
    provider,
    model: 'mock',
    ...(reactMode && { reactMode }),
    recordReceipt: false,
  }).tool(acknowledge);
  if (search !== 'none') {
    const store = Object.assign(new InMemoryStore(), {
      ranksBy: 'server-text' as const,
      supportsVectorSearch: false as const,
      searchWithOutcome: vi
        .fn()
        .mockResolvedValue(
          search === 'timeout' ? { ok: false, code: 'timeout' } : { ok: true, value: [candidate] },
        ),
    });
    builder = builder.rag(defineRAG({ id: 'docs', store, threshold: 0.9 }));
  }
  const agent = builder.build();
  const rec = recordRun(agent, { accountEvidence: true });
  try {
    const answer = await agent.run({ message: 'What should I know?' });
    rec.stop();
    const recording = rec.toRecording();
    const data = JSON.parse(toWireJson(recording));
    return { answer, data, evidence: accountEvidenceOf(recording, data) };
  } finally {
    rec.stop();
    await agent.shutdown();
  }
}

const cases = (['timeout', 'below the score floor', 'none'] as const).flatMap((search) =>
  (['dynamic', 'dynamic-grouped', 'dynamic-whole-pass', undefined] as const).map((reactMode) => ({
    search,
    reactMode,
  })),
);

describe('the projection carries every state key the account reads', () => {
  it.each(cases)(
    'memory search $search, reactMode $reactMode: same account from the projection',
    async ({ search, reactMode }) => {
      const { answer, data, evidence } = await record(search, reactMode);
      const runId = data.events[0].meta.runId;
      const whole = explainRecording({ data, runId }, {});
      expect(whole?.account.answer.value).toBe(reply);
      if (search !== 'none') {
        // The library's own warning, not the model's words.
        expect(String(answer)).toContain('Not sure');
        expect(whole?.account.facts.standing).toMatchObject({ value: 'not-sure' });
        expect(whole?.account.facts.limitsBlock).toMatchObject({ source: 'library' });
      }
      // Archives rebuild the facts from the base without an enrolled companion.
      const archive = archivedAccount(data, data.snapshot.runId, runId, 1_000_000);
      expect(archive).toBeDefined();
      expect(explainRecording({ data: archive, runId }, {})).toStrictEqual(whole);
      expect(evidence).toBeDefined();
      const restored = readAccountEvidence(JSON.parse(toWireJson(evidence)), data.snapshot.runId);
      expect(restored).not.toBe('outdated');
      expect(explainRecording({ data: restored, runId }, {})).toStrictEqual(whole);
    },
  );

  it.each(cases)(
    'memory search $search, reactMode $reactMode: no key outside the projection changes the account',
    async ({ search, reactMode }) => {
      const { data } = await record(search, reactMode);
      const runId = data.events[0].meta.runId;
      const whole = JSON.stringify(explainRecording({ data, runId }, {}));
      const kept = new Set<string>(ACCOUNT_STATE_KEYS);
      const outside = Object.keys(data.snapshot.sharedState).filter((key) => !kept.has(key));
      expect(outside.length).toBeGreaterThan(0);
      const read: string[] = [];
      for (const key of outside) {
        const without = structuredClone(data);
        delete without.snapshot.sharedState[key];
        if (JSON.stringify(explainRecording({ data: without, runId }, {})) !== whole)
          read.push(key);
      }
      // A key named here is read by the account and missing from ACCOUNT_STATE_KEYS.
      expect(read).toEqual([]);
    },
  );

  it('the guard itself sees a missing key: without `iteration` the warning is lost', async () => {
    const { data } = await record('timeout', undefined);
    const runId = data.events[0].meta.runId;
    const without = structuredClone(data);
    delete without.snapshot.sharedState.iteration;
    expect(
      explainRecording({ data: without, runId }, {})?.account.facts.standing,
    ).not.toMatchObject({ value: 'not-sure' });
  });
});
