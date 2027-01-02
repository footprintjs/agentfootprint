import { flowChart } from 'footprintjs';
import { expect, it, vi } from 'vitest';
import { mock } from '../../adapters/llm/MockProvider.js';
import { Agent, flowchartAsRunner, LLMCall, workflow } from '../../index.js';
import { readOuterRun, recordRun } from '../../observe.js';

interface State {
  message: string;
  draft: string;
}

const settings = { id: 'my-loop', name: 'My loop', version: '1.0.0' };

it('the AI receives exactly the selected text and owns the final reply', async () => {
  const seen: string[] = [];
  const provider = mock({
    respond: ({ messages }) => {
      seen.push(messages.at(-1)!.content);
      return 'model reply';
    },
  });
  const flowchart = flowChart<State>(
    'Draft',
    (scope) => {
      scope.draft = scope.message + '?';
    },
    'draft',
  ).build();
  const answer = vi.fn((state: State) => 'selected ' + state.draft);
  const mine = flowchartAsRunner({ ...settings, flowchart, answer });
  const aiCall = LLMCall.create({ model: 'mock', provider }).system('').build();
  const result = await workflow(mine, aiCall).run({ message: 'when' });
  expect(seen).toEqual(['selected when?']);
  expect(result).toBe('model reply');
  expect(answer).toHaveBeenCalledTimes(1);
});

it('counts both mounts of the same nested chart', async () => {
  const model = LLMCall.create({ model: 'inside', provider: mock({ reply: 'ok' }) }).build();
  const child = flowChart<State>(
    'Begin',
    (s) => {
      s.draft = 'hi';
    },
    'begin',
  )
    .addSubFlowChartNext('call', model.getSpec(), 'model', {
      inputMapper: () => ({ message: 'hi' }),
      outputMapper: (text) => ({ draft: text }),
    })
    .build();
  const flowchart = flowChart<State>(
    'Start',
    (s) => {
      s.draft = 'ok';
    },
    'start',
  )
    .addSubFlowChartNext('a', child, 'First')
    .addSubFlowChartNext('b', child, 'Second')
    .addFunction(
      'Finish',
      (scope) => {
        scope.draft = 'selected';
      },
      'finish',
    )
    .build();
  const mine = flowchartAsRunner({ ...settings, flowchart, answer: () => 'selected' });
  const trace = recordRun(mine);
  try {
    await mine.run({ message: 'question' });
    const saved = await readOuterRun(trace.toRecording());
    expect(saved?.models?.map((m) => m.at)).toEqual(['flowchart/a/call', 'flowchart/b/call']);
    expect(saved?.answer).toBe('selected');
    expect(saved).not.toHaveProperty('ownAnswer');
  } finally {
    trace.stop();
    await mine.shutdown();
  }
});

it('keeps the stages and events of both mounted runners in a single recording', async () => {
  const call = LLMCall.create({ model: 'model-a', provider: mock({ reply: 'draft' }) }).build();
  const agent = Agent.create({ model: 'model-b', provider: mock({ reply: 'reviewed' }) }).build();
  const flowchart = flowChart<State>(
    'Start',
    (scope) => {
      scope.draft = scope.message;
    },
    'start',
  )
    .addSubFlowChartNext('call', call.getSpec(), 'Draft', {
      inputMapper: (parent) => ({ message: parent.draft }),
      outputMapper: (text) => ({ draft: text }),
    })
    .addSubFlowChartNext('agent', agent.getSpec(), 'Review', {
      // A hand-written mount must supply the identity required by Agent.
      inputMapper: (parent) => ({ message: parent.draft, identity: { conversationId: 'review' } }),
      outputMapper: (text) => ({ draft: text }),
    })
    .addFunction(
      'Finish',
      (scope) => {
        scope.draft += '!';
      },
      'finish',
    )
    .build();
  const mine = flowchartAsRunner({ ...settings, flowchart, answer: (state) => state.draft });
  const spec = mine.getSpec();
  const stages: string[] = [];
  const off = mine.attach({
    id: 'addresses',
    onStageStart: (event) => {
      stages.push(event.runtimeStageId);
    },
  });
  const calls = vi.fn();
  const unsubscribe = mine.on('agentfootprint.stream.llm_end', calls);
  const trace = recordRun(mine);
  try {
    expect(await mine.run('question')).toBe('reviewed!');
  } finally {
    trace.stop();
    off();
    unsubscribe();
  }
  expect(mine.getSpec()).toBe(spec);
  expect(await readOuterRun(trace.toRecording())).toMatchObject({
    question: 'question',
    answer: 'reviewed!',
    models: [
      { at: 'flowchart/call', model: 'model-a' },
      { at: 'flowchart/agent', model: 'model-b' },
    ],
  });
  expect(stages).toContainEqual(expect.stringMatching(/^flowchart\/start#\d+$/));
  expect(stages).toContainEqual(expect.stringMatching(/^flowchart\/finish#\d+$/));
  expect(calls).toHaveBeenCalledTimes(2);
  const types = trace.toRecording().events.map((event) => event.type);
  expect(types.filter((type) => type === 'agentfootprint.stream.llm_end')).toHaveLength(2);
  expect(types).toContain('agentfootprint.agent.iteration_start');
});
