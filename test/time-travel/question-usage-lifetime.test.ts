import { describe, expect, it } from 'vitest';
import { Agent } from '../../src/index.js';
import { questionUsage, recordRun } from '../../src/observe.js';
import type { LLMCallHooks, LLMResponse, ReportedUsage } from '../../src/providers.js';
import { withRetry } from '../../src/resilience/index.js';

const answer: LLMResponse = {
  content: 'done',
  toolCalls: [],
  usage: { input: 0, output: 0 },
  stopReason: 'stop',
};
const usage = (input: number): ReportedUsage => ({
  inputBasis: 'fresh',
  input,
  output: 1,
  cacheRead: 0,
  cacheWrite: 0,
  final: true,
});

function gate() {
  let release = () => {};
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { ready, release };
}

async function saveNestedRetry(mode: 'retired' | 'in-flight' | 'active-sibling') {
  const entered = gate();
  const sendReport = gate();
  let firstHooks: LLMCallHooks | undefined;
  let pending: Promise<LLMResponse> | undefined;
  let attempts = 0;
  const nested = withRetry(
    {
      name: 'nested-fixture',
      async complete(_request, hooks) {
        if (mode === 'in-flight') {
          entered.release();
          await sendReport.ready;
        }
        hooks?.onUsageReported?.(usage(99));
        return answer;
      },
    },
    { maxAttempts: 1 },
  );
  const provider = withRetry(
    {
      name: 'retry-fixture',
      async complete(request, hooks) {
        if (++attempts === 1) {
          firstHooks = hooks;
          hooks?.onUsageReported?.(usage(10));
          if (mode === 'in-flight') {
            pending = nested.complete(request, hooks);
            await entered.ready;
          }
          throw Error('retry fixture');
        }
        firstHooks?.onUsageReported?.(usage(123));
        if (mode === 'in-flight') {
          sendReport.release();
          await pending;
        } else {
          await nested.complete(request, firstHooks);
          if (mode === 'active-sibling') await nested.complete(request, hooks);
        }
        hooks?.onUsageReported?.(usage(20));
        return answer;
      },
    },
    { maxAttempts: 2, initialDelayMs: 0 },
  );
  const agent = Agent.create({
    provider,
    model: 'receipt-fixture',
    recordUsageReceipts: true,
  }).build();
  const recorder = recordRun(agent);
  try {
    expect(await agent.run({ message: 'Read the fixture.' })).toBe('done');
    const saved = JSON.parse(JSON.stringify(recorder.toRecording()));
    const receipt = questionUsage([saved], {
      rateCardFor: () => ({
        table: { name: 'fixture', pricePerToken: (_model, kind) => (kind === 'input' ? 1 : 0) },
        source: 'offline fixture',
        effectiveDate: '2026-01-01',
      }),
    });
    return {
      rows: receipt.calls[0]?.attempts.map((row) => [
        row.provider,
        row.settlement,
        row.reported?.input,
      ]),
      usd: receipt.usd,
    };
  } finally {
    recorder.stop();
    await agent.shutdown();
  }
}

describe('usage reports belong to the active provider attempt', () => {
  it('retains both retry charges when a settled hook starts a child', async () => {
    expect(await saveNestedRetry('retired')).toEqual({
      rows: [
        ['retry-fixture', 'failed', 10],
        ['retry-fixture', 'response', 20],
      ],
      usd: { known: 30, incomplete: 0 },
    });
  });

  it('keeps a child admitted before retirement unknown when it reports and settles later', async () => {
    expect(await saveNestedRetry('in-flight')).toEqual({
      rows: [
        ['retry-fixture', 'failed', 10],
        ['nested-fixture', 'unsettled', undefined],
        ['retry-fixture', 'response', 20],
      ],
      usd: { known: 30, incomplete: 1 },
    });
  });

  it('counts the active sibling once while the retired sibling stays closed', async () => {
    expect(await saveNestedRetry('active-sibling')).toEqual({
      rows: [
        ['retry-fixture', 'failed', 10],
        ['nested-fixture', 'response', 99],
      ],
      usd: { known: 109, incomplete: 0 },
    });
  });
});
