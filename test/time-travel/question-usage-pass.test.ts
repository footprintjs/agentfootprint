import { expect, it } from 'vitest';
import { Agent, defineTool, Parallel, Sequence } from '../../src/index.js';
import { questionUsage, recordRun } from '../../src/observe.js';
import type { LLMProvider } from '../../src/providers.js';

const modes = ['classic', 'dynamic', 'dynamic-grouped', 'dynamic-whole-pass'] as const;

function fixture(reactMode: (typeof modes)[number], secondInput = 41) {
  let sends = 0;
  const provider: LLMProvider = {
    name: 'fixture',
    async complete(_request, hooks) {
      const first = ++sends === 1;
      const input = first ? 10 : secondInput;
      hooks?.onUsageReported?.({
        inputBasis: 'fresh',
        input,
        output: 3,
        cacheRead: 0,
        cacheWrite: 0,
        final: true,
      });
      return {
        content: first ? '' : 'done',
        toolCalls: first ? [{ id: 'read-1', name: 'read', args: {} }] : [],
        usage: { input, output: 3 },
        stopReason: first ? 'tool_use' : 'stop',
      };
    },
  };
  const agent = Agent.create({ provider, model: 'fixture', recordUsageReceipts: true, reactMode })
    .tool(
      defineTool({
        name: 'read',
        description: 'Read one value',
        inputSchema: { type: 'object' },
        execute: () => 'a',
      }),
    )
    .build();
  return { agent, sends: () => sends };
}

it.each(modes)(
  'keeps each direct %s call once across a snapshot and saved recording',
  async (mode) => {
    const { agent, sends } = fixture(mode);
    const recorder = recordRun(agent);
    try {
      await agent.run({ message: 'Read' });
      expect(sends()).toBe(2);
      const saved = JSON.parse(JSON.stringify(recorder.toRecording()));
      const snapshot = agent.getLastSnapshot();
      for (const sources of [[snapshot], [saved], [snapshot, saved]]) {
        const result = questionUsage(sources);
        expect(result.unavailable).toBe(0);
        expect(result.calls.map((c) => c.key.epoch)).toEqual([1, 2]);
        expect(result.tokens.inputTotal).toEqual({ known: 51, incomplete: 0 });
        expect(result.tokens.output).toEqual({ known: 6, incomplete: 0 });
      }
    } finally {
      recorder.stop();
      await agent.shutdown();
    }
  },
);

it.each(modes)('refuses %s siblings whose local epochs collide', async (mode) => {
  for (const parallel of [false, true]) {
    const first = fixture(mode);
    // Equal usage can look like a duplicate. Unequal usage can look like a corrupted call.
    const second = fixture(mode, parallel ? 17 : 41);
    const root = parallel
      ? Parallel.create()
          .branch('first', first.agent)
          .branch('second', second.agent)
          .mergeWithFn(() => 'done')
          .build()
      : Sequence.create().step('first', first.agent).step('second', second.agent).build();
    const recorder = recordRun(root);
    try {
      await root.run({ message: 'Read' });
      expect([first.sends(), second.sends()]).toEqual([2, 2]);
      const saved = JSON.parse(JSON.stringify(recorder.toRecording()));
      for (const source of [root.getLastSnapshot(), saved]) {
        const result = questionUsage([source]);
        expect(result.calls).toHaveLength(0);
        expect(result.unavailable).toBe(1);
        expect(result.tokens.inputTotal).toEqual({ known: null, incomplete: 1 });
      }
    } finally {
      recorder.stop();
      await first.agent.shutdown();
      await second.agent.shutdown();
    }
  }
});
