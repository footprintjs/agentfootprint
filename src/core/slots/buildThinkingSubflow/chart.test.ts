import { describeChart } from 'footprintjs';
import { describe, expect, it, vi } from 'vitest';
import { Agent, LLMCall, type LLMProvider, type LLMResponse } from '../../../index.js';
import type { ThinkingBlock, ThinkingHandler } from '../../../thinking/types.js';
import { buildThinkingSubflow } from '../buildThinkingSubflow.js';

const rawThinking = { fixture: 'provider input' };
const persisted: ThinkingBlock = { type: 'thinking', content: 'step', signature: 'sig-exact' };

describe('NormalizeThinking callers', () => {
  const callers = {
    flat: (provider: LLMProvider) => Agent.create({ provider, model: 'mock' }).build(),
    grouped: (provider: LLMProvider) =>
      Agent.create({ provider, model: 'mock', reactMode: 'dynamic-grouped' }).build(),
    standalone: (provider: LLMProvider) => LLMCall.create({ provider, model: 'mock' }).build(),
  };

  describe.each(Object.entries(callers))('%s', (name, build) => {
    it.each(['output', 'empty', 'missing raw', 'no handler', 'failure'] as const)(
      'records the %s outcome',
      async (outcome) => {
        const normalize = vi.fn((): readonly ThinkingBlock[] => {
          if (outcome === 'failure') throw new TypeError('invalid thinking');
          if (outcome === 'empty') return [];
          return [{ ...persisted, providerMeta: { private: 'handler-only' } }];
        });
        const handler: ThinkingHandler = { id: 'test-normalize', normalize };
        const provider: LLMProvider = {
          name: 'thinking-provider',
          ...(outcome !== 'no handler' && { thinkingHandler: handler }),
          complete: vi.fn(
            async (): Promise<LLMResponse> => ({
              content: 'final',
              toolCalls: [],
              usage: { input: 1, output: 1 },
              stopReason: 'end_turn',
              ...(outcome !== 'missing raw' && { rawThinking }),
            }),
          ),
        };
        const runner = build(provider);
        const summaries: unknown[] = [];
        const failures: unknown[] = [];
        runner.on('agentfootprint.stream.thinking_end', ({ payload }) => summaries.push(payload));
        runner.on('agentfootprint.agent.thinking_parse_failed', ({ payload }) =>
          failures.push(payload),
        );

        expect(await runner.run({ message: 'go' })).toBe('final');
        expect(provider.complete).toHaveBeenCalledTimes(1);
        if (outcome === 'missing raw' || outcome === 'no handler') {
          expect(normalize).not.toHaveBeenCalled();
        } else {
          expect(normalize).toHaveBeenCalledExactlyOnceWith(rawThinking);
        }
        const snapshot = runner.getLastSnapshot();
        expect(snapshot).toBeDefined();
        const stored = JSON.stringify(snapshot);
        if (name === 'standalone') {
          // LLMCall keeps the blocks in its nested recording.
          expect(stored.includes(JSON.stringify(persisted))).toBe(outcome === 'output');
        } else {
          expect(snapshot?.sharedState.thinkingBlocks ?? []).toEqual(
            outcome === 'output' ? [persisted] : [],
          );
        }
        expect(stored).not.toContain('handler-only');

        if (outcome === 'output') {
          expect(summaries).toEqual([
            { iteration: 1, blockCount: 1, totalChars: 4, blocks: [persisted] },
          ]);
        } else if (outcome === 'empty') {
          expect(summaries).toEqual([{ iteration: 1, blockCount: 0, totalChars: 0 }]);
        } else {
          expect(summaries).toEqual([]);
        }
        expect(failures).toEqual(
          outcome === 'failure' && name !== 'standalone'
            ? [
                {
                  providerName: provider.name,
                  subflowId: handler.id,
                  error: 'invalid thinking',
                  errorName: 'TypeError',
                  iteration: 1,
                },
              ]
            : [],
        );
      },
    );
  });
});

it('describes the existing stage ID and purpose', () => {
  const chart = buildThinkingSubflow({ id: 'example', normalize: () => [] }, 'example');
  expect(JSON.stringify(chart.buildTimeStructure)).toContain('thinking-example');
  expect(describeChart(chart)).toContain('Normalize example thinking blocks');
});
