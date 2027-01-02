import { flowChart, type TypedScope } from 'footprintjs';
import { describe, expect, it, vi } from 'vitest';
import { flowchartAsRunner, graph, isPaused, Loop, Sequence, workflow } from '../../../index.js';

interface State {
  message: string;
  draft: string;
}

const settings = { id: 'my-loop', name: 'My loop', version: '1.0.0' };
const flowchart = flowChart<State>(
  'Draft',
  (scope) => {
    scope.draft = `draft(${scope.message})`;
  },
  'draft',
).build();

function makeRunner() {
  return flowchartAsRunner({ ...settings, flowchart, answer: (state) => `sent(${state.draft})` });
}

describe('the selected text crosses every mount', () => {
  it('uses the selection even when the last step returns nothing', async () => {
    const runner = makeRunner();
    const question = { message: 'q' };
    expect(await runner.run(question)).toBe('sent(draft(q))');
    const single = graph({ nodes: [{ id: 'mine', runner }], edges: [] });
    expect(await single.run(question)).toEqual({ mine: 'sent(draft(q))' });
    const chain = graph({
      nodes: [
        { id: 'first', runner },
        { id: 'next', runner },
      ],
      edges: [{ from: 'first', to: 'next' }],
    });
    expect(await chain.run(question)).toEqual({
      first: 'sent(draft(q))',
      next: 'sent(draft(sent(draft(q))))',
    });
    const sequence = Sequence.create().step('first', runner).step('next', runner).build();
    expect(await sequence.run(question)).toBe('sent(draft(sent(draft(q))))');
    expect(await Loop.create().repeat(runner).times(2).build().run(question)).toBe(
      'sent(draft(sent(draft(q))))',
    );
  });

  it.each([undefined, null, false, 42, {}, [], '', '   '])(
    'rejects an invalid selection %j before the next step',
    async (value) => {
      // @ts-expect-error test a JavaScript selector that breaks its contract
      const runner = flowchartAsRunner({ ...settings, flowchart, answer: () => value });
      const after = vi.fn(() => 'too late');
      const next = flowchartAsRunner({ ...settings, flowchart, answer: after });
      await expect(runner.run('q')).rejects.toThrow(/my-loop.*answer/);
      await expect(workflow(runner, next).run({ message: 'q' })).rejects.toThrow(/my-loop.*answer/);
      expect(after).not.toHaveBeenCalled();
    },
  );

  it('propagates failure without selecting an answer from partial state', async () => {
    const answer = vi.fn(() => 'too soon');
    const failed = flowChart<State>(
      'Fail',
      (scope) => {
        scope.draft = 'partial';
        throw new Error('chart failed');
      },
      'fail',
    ).build();
    const runner = flowchartAsRunner({ ...settings, flowchart: failed, answer });
    await expect(runner.run('q')).rejects.toThrow('chart failed');
    expect(answer).not.toHaveBeenCalled();
  });

  it('defers selection until resume, and calls it exactly once', async () => {
    const answer = vi.fn((state: State) => state.draft);
    const pausing = flowChart<State>(
      'Draft',
      (scope) => {
        scope.draft = scope.$getArgs<{ message: string }>().message;
      },
      'draft',
    )
      .addPausableFunction(
        'Ask',
        {
          execute: () => ({ question: 'Which day?' }),
          resume: (scope, day) => {
            scope.draft = `${scope.draft} ${String(day)}`;
          },
        },
        'ask',
      )
      .build();
    const runner = flowchartAsRunner({ ...settings, flowchart: pausing, answer });
    const paused = await runner.run({ message: 'sent' });
    if (!isPaused(paused)) throw new Error('Expected a pause');
    expect(paused.pauseData).toEqual({ question: 'Which day?' });
    expect(answer).not.toHaveBeenCalled();
    expect(await runner.resume(paused.checkpoint, 'Monday')).toBe('sent Monday');
    expect(answer).toHaveBeenCalledTimes(1);
  });

  it('refuses a primitive in place of the state', async () => {
    const explicit = flowChart<string, TypedScope<State>>('Text', () => 'raw', 'text').build();
    const runner = flowchartAsRunner({
      ...settings,
      flowchart: explicit,
      answer: () => 'not state',
    });
    await expect(runner.run('q')).rejects.toThrow(/my-loop.*answer/);
  });
});
