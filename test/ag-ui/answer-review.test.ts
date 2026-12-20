import { describe, expect, it } from 'vitest';

import { isReviewing } from '../../examples/features/136-answer-review.js';
import { agUi, type AgUiEvent } from '../../src/doors/ag-ui.js';
import { mock } from '../../src/doors/providers.js';
import { Agent, defineTool } from '../../src/index.js';
import { streamHandler } from '../../src/hosting/streamHandler.js';

describe('answer review through the ordinary AG-UI host', () => {
  it.each([true, false])(
    'publishes the actual review route only (empty lookup: %s)',
    async (empty) => {
      const reviewed = 'The lookup did not establish the answer.';
      const draft = empty ? 'Draft that should stay private.' : 'The lookup found a match.';
      const provider = mock({
        replies: [
          { content: '', toolCalls: [{ id: 'lookup_1', name: 'lookup', args: {} }] },
          { content: draft },
          ...(empty ? [{ content: reviewed }] : []),
        ],
      });
      const runner = Agent.create({ provider, model: 'mock' })
        .tool(
          defineTool({
            name: 'lookup',
            description: 'Look up a record.',
            inputSchema: { type: 'object', properties: {} },
            execute: () => (empty ? [] : [{ name: 'match' }]),
          }),
        )
        .answerReview({ show: 'facts' })
        .build();
      const observed: Array<{ chosen: string; iterIndex: number }> = [];
      runner.on('agentfootprint.agent.route_decided', ({ payload }) => {
        observed.push({ chosen: payload.chosen, iterIndex: payload.iterIndex });
      });
      const handle = streamHandler({
        agent: () => runner,
        adapter: agUi(),
        threads: {
          bind: ({ conversation }) => ({
            sessionId: conversation,
            identity: { principal: 'test-user', conversationId: conversation },
          }),
        },
        heartbeatMs: 0,
      });
      const reply = await handle(
        new Request('http://localhost/agent', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            threadId: 'thread-1',
            runId: 'run-1',
            tools: [],
            context: [],
            messages: [{ id: 'message-1', role: 'user', content: 'What did the lookup find?' }],
          }),
        }),
      );
      expect(reply.status).toBe(200);
      const wire = await reply.text();
      const events = wire
        .split('\n\n')
        .filter((frame) => frame.startsWith('data: '))
        .map((frame) => JSON.parse(frame.slice('data: '.length)) as AgUiEvent);
      const native = observed.filter((route) => route.chosen === 'answer-review');
      const routes = events.filter(
        (event) => event.type === 'CUSTOM' && event.name === 'agentfootprint.agent.route_decided',
      );
      const reviews = routes.filter(
        (event) => (event.value as { chosen?: string }).chosen === 'answer-review',
      );
      expect(native).toHaveLength(empty ? 1 : 0);
      expect(reviews.map((event) => event.value)).toEqual(native);
      expect(routes.map((event) => event.value)).toEqual(observed);
      expect(events[0]).toMatchObject({
        type: 'RUN_STARTED',
        runId: 'run-1',
        threadId: 'thread-1',
      });
      expect(events.at(-1)).toMatchObject({ type: 'RUN_FINISHED', runId: 'run-1' });
      const text = events
        .flatMap((event) => (event.type === 'TEXT_MESSAGE_CONTENT' ? [event.delta] : []))
        .join('');
      expect(text).toContain(empty ? reviewed : draft);
      let reviewing = false;
      const updates: boolean[] = [];
      for (const event of events) {
        const next = isReviewing(reviewing, event);
        if (next !== reviewing) updates.push(next);
        reviewing = next;
      }
      expect(updates).toEqual(empty ? [true, false] : []);
      if (empty) {
        const start = events.indexOf(reviews[0]!);
        const textOf = (part: AgUiEvent[]) =>
          part
            .flatMap((event) => (event.type === 'TEXT_MESSAGE_CONTENT' ? [event.delta] : []))
            .join('');
        expect(textOf(events.slice(0, start))).toBe('');
        expect(JSON.stringify(events)).not.toContain(draft);
        expect(textOf(events.slice(start + 1))).toContain(reviewed);
      }
    },
  );
});
