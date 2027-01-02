import { flowChart } from 'footprintjs';
import { expect, it } from 'vitest';
import { Agent, workflow, LLMCall, flowchartAsRunner } from '../../index.js';
import { mock } from '../../doors/providers.js';
import { recordRun, readOuterRun } from '../../observe.js';
import { conversationRedaction } from '../../redaction/conversation.js';
import { flowchartAsMemory, type MemoryState } from '../../doors/memory.js';

const marker = 'inner-protected-note';
const provider = (reply: string) => mock({ reply, thinkingMs: 0, chunkDelayMs: 0 });
interface Notes extends MemoryState {
  reply: string;
}
function member() {
  return Agent.create({
    model: 'inside',
    provider: provider(marker),
    // Our mapper creates a new field. Name it in the child's policy too.
    redact: conversationRedaction({ keys: ['reply'] }),
  }).build();
}

it.each(['read', 'write'])(
  'carries a mounted Agent policy through %s and its parent workflow',
  async (mode) => {
    const inner = member();
    const chart = flowChart<Notes>(
      'Enter',
      (s) => {
        s.formatted = [];
      },
      'enter',
    )
      .addSubFlowChartNext('inner', inner.getSpec(), 'Private lookup', {
        inputMapper: () => ({
          message: 'private question',
          identity: { conversationId: 'example' },
        }),
        outputMapper: (reply) => ({ reply }),
      })
      .addFunction(
        'Finish',
        (s) => {
          s.formatted = [{ role: 'system', content: s.reply }];
        },
        'finish',
      )
      .build();
    const empty = flowChart<MemoryState>(
      'Skip',
      (s) => {
        s.formatted = [];
      },
      'skip',
    ).build();
    const memory = flowchartAsMemory({
      id: 'notes',
      name: 'lookup',
      read: mode === 'read' ? chart : empty,
      write: mode === 'write' ? chart : undefined,
    });
    const outer = Agent.create({ model: 'outer', provider: provider('ok') })
      .memory(memory)
      .build();
    const last = LLMCall.create({ model: 'last', provider: provider('end') }).build();
    const pipeline = workflow(outer, last);
    try {
      for (const runner of [outer, pipeline]) {
        const recorder = recordRun(runner);
        try {
          await runner.run({ message: 'public question' });
          const saved = recorder.toRecording();
          expect(saved.events.some((e) => e.type === 'agentfootprint.stream.llm_end')).toBe(true);
          expect(JSON.stringify(saved)).not.toContain(marker);
          expect(await readOuterRun(saved)).toMatchObject({ redacted: true });
        } finally {
          recorder.stop();
        }
      }
    } finally {
      await pipeline.shutdown();
      await outer.shutdown();
      await inner.shutdown();
    }
  },
);

it('refuses unresolved mounts before exposing an unknown policy', () => {
  const chart = flowChart<Notes>(
    'Enter',
    (s) => {
      s.formatted = [];
    },
    'enter',
  )
    .addLazySubFlowChartNext('private', () => member().getSpec(), 'Deferred lookup')
    .build();
  expect(() =>
    flowchartAsRunner({
      id: 'r',
      name: 'runner',
      version: 'v1',
      flowchart: chart,
      answer: () => 'ok',
    }),
  ).toThrow(/lazy mount/i);
  const memory = flowchartAsMemory({ id: 'notes', name: 'lookup', read: chart });
  expect(() =>
    Agent.create({ model: 'outer', provider: provider('ok') })
      .memory(memory)
      .build(),
  ).toThrow(/lazy mount/i);
});
