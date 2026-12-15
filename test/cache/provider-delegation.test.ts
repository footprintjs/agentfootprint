import { describe, expect, it } from 'vitest';
import { Agent, receiptAt, type LLMProvider, type LLMRequest } from '../../src/index.js';
import { wrapProvider } from '../../src/doors/providers.js';
import { trackRecallRequests } from '../../src/core/agent/stages/callLLM/recallRequest.js';
import {
  completeObserved,
  streamObserved,
} from '../../src/core/agent/stages/callLLM/servedRequest.js';

const response = {
  content: 'ok',
  toolCalls: [],
  stopReason: 'end_turn' as const,
  usage: { input: 100, output: 1 },
};

function fixture(streaming: boolean) {
  const sent: LLMRequest[] = [];
  const complete: LLMProvider['complete'] = async (request, hooks) => {
    sent.push(request);
    hooks?.onUsageReported?.({
      inputBasis: 'fresh',
      final: true,
      input: sent.length * 100,
      output: sent.length,
    });
    return response;
  };
  const provider: LLMProvider = {
    name: 'leaf',
    complete,
    ...(streaming && {
      async *stream(request, hooks) {
        const reply = await complete(request, hooks);
        yield { content: reply.content, done: true, tokenIndex: 0, response: reply };
      },
    }),
  };
  return { provider, sent };
}

describe.each([false, true])('wrapper request evidence (streaming=%s)', (streaming) => {
  it.each([true, false])(
    'uses the memory on the delegated request (removed=%s)',
    async (remove) => {
      const { provider, sent } = fixture(streaming);
      const messages = [{ role: 'user' as const, content: 'Question' }];
      const request = { model: 'one', messages, systemPrompt: 'memory item' };
      const tracker = trackRecallRequests(
        [
          {
            source: 'memory',
            sourceId: 'one',
            rawContent: request.systemPrompt,
            rankPosition: 1,
            retrievalScore: 1,
          },
        ],
        messages,
        messages,
        undefined,
        request.systemPrompt,
      );
      const effective = remove ? { ...request, systemPrompt: '' } : request;
      const wrapped = wrapProvider(provider, {
        complete: (_req, next) => next.complete(effective),
        stream: (_req, next) => next.stream!(effective),
      });
      if (streaming) {
        for await (const chunk of streamObserved(wrapped, request, tracker.hooks({}), undefined)) {
          expect(chunk.response).toBe(response);
        }
      } else {
        await completeObserved(wrapped, request, tracker.hooks({}), undefined);
      }
      expect(sent).toEqual([effective]);
      const inclusion = remove ? 'absent' : 'present';
      expect(tracker.summary()).toEqual({
        accepted: inclusion,
        acceptedCount: remove ? 0 : 1,
        exposure: inclusion,
        committedProviderResponse: true,
      });
    },
  );

  it('keeps both ordinary usage rows with the effective models', async () => {
    const { provider, sent } = fixture(streaming);
    const wrapped = wrapProvider(provider, {
      name: 'wrapper',
      async complete(request, next) {
        await next.complete();
        return next.complete({ ...request, model: 'two' });
      },
      stream: streaming
        ? async function* (request, next) {
            await next.complete();
            yield* next.stream!({ ...request, model: 'two' });
          }
        : undefined,
    });
    const agent = Agent.create({
      provider: wrapped,
      model: 'one',
      recordUsageReceipts: true,
    }).build();
    try {
      expect(await agent.run('Question')).toBe('ok');
      expect(sent.map((r) => r.model)).toEqual(['one', 'two']);
      expect(receiptAt(agent.getLastSnapshot(), 1)?.usage?.attempts).toMatchObject([
        {
          provider: 'leaf',
          model: 'one',
          settlement: 'response',
          reported: { input: 100, output: 1 },
        },
        {
          provider: 'leaf',
          model: 'two',
          settlement: 'response',
          reported: { input: 200, output: 2 },
        },
      ]);
    } finally {
      await agent.shutdown();
    }
  });
});
