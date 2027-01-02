import { flowChart } from 'footprintjs';
import { it, expect } from 'vitest';
import { flowchartAsRunner, graph, isPaused, workflow, Sequence, Loop } from '../../index.js';
import { recordRun, readOuterRun } from '../../observe.js';

const message = 'Which day?';
const settings = { id: 'note', name: 'Day', version: 'v1' };
type State = { message: string; value: string };

it.each(['workflow', 'graph', 'sequence', 'loop'])(
  'preserves the question across a %s pause',
  async (kind) => {
    const rewrite = flowchartAsRunner({
      ...settings,
      flowchart: flowChart<State>(
        'Rewrite',
        (s) => {
          s.value = 'different question';
        },
        'rewrite',
      ).build(),
      answer: (s) => s.value,
    });
    const child = flowchartAsRunner({
      ...settings,
      flowchart: flowChart<State>(
        'Start',
        (s) => {
          s.value = 'pending';
        },
        'start',
      )
        .addPausableFunction(
          'Ask',
          {
            execute: () => ({ question: 'Day?' }),
            resume: (s, answer) => {
              s.value = String(answer);
            },
          },
          'ask',
        )
        .build(),
      answer: (s) => s.value,
    });
    const runner =
      kind === 'workflow'
        ? workflow(rewrite, child)
        : kind === 'graph'
        ? graph({ nodes: [{ id: 'n', runner: child }], edges: [] })
        : kind === 'sequence'
        ? Sequence.create().step('a', rewrite).step('b', child).build()
        : Loop.create().repeat(child).times(1).build();
    const paused = await runner.run({ message });
    if (!isPaused(paused)) throw new Error('Expected pause');
    // An observer may join only for the resume, after storage and reloading.
    const saved = JSON.parse(JSON.stringify(paused.checkpoint));
    const recorder = recordRun(runner);
    try {
      await runner.resume(saved, 'Friday');
      expect(await readOuterRun(recorder.toRecording())).toMatchObject({
        question: message,
        answer: 'Friday',
        status: 'completed',
      });
    } finally {
      recorder.stop();
      await runner.shutdown();
    }
  },
);
