import { FlowChartExecutor } from 'footprintjs';
import { expect, it, vi } from 'vitest';
import { recordSkillBody } from '../../../injection-engine/skillBodyEvidence.js';
import type { MessageInjectionRecord } from '../../../recorders/core/types.js';
import { buildMessagesSlot } from '../buildMessagesSlot.js';

it('credits explicit injection before a proved skill body and keeps exact tool occurrences', async () => {
  const content = 'Read the fixture label.';
  const body = {
    role: 'tool',
    content,
    toolName: 'read_skill',
    toolCallId: 'read-1',
    toolSkillBody: recordSkillBody('instructions', content, content),
    callOccurrenceKey: [1, 2, 3, 4, 0] as const,
  } as const;
  const executor = new FlowChartExecutor(
    buildMessagesSlot({ skillBodies: new Map([['instructions', content]]) }),
  );
  await executor.run({
    input: {
      iteration: 2,
      messages: [
        body,
        {
          ...body,
          toolCallId: 'read-2',
          callOccurrenceKey: [1, 2, 3, 4, 1],
          injectedBy: { injectionId: 'explicit', flavor: 'fact', iteration: 2 },
        },
        {
          ...body,
          toolCallId: 'read-3',
          callOccurrenceKey: [1, 2, 3, 4, 2],
          content: 'Different body.',
        },
      ],
    },
  });
  const output = executor.getSnapshot().sharedState.messagesInjections as MessageInjectionRecord[];
  expect(
    output.map(({ source, sourceId, position, callOccurrenceKey }) => [
      source,
      sourceId,
      position,
      callOccurrenceKey,
    ]),
  ).toEqual([
    ['skill', 'instructions', 0, undefined],
    ['fact', 'explicit', 1, undefined],
    ['tool-result', 'read-3', 2, [1, 2, 3, 4, 2]],
  ]);
});

it('records each overflow but warns once per built Messages chart', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const chart = buildMessagesSlot({ budgetCap: 1 });
    const input = { messages: [{ role: 'user', content: 'Keep the whole message.' }] };
    const first = new FlowChartExecutor(chart);
    const second = new FlowChartExecutor(chart);
    for (const executor of [first, second]) {
      await executor.run({ input });
      const { messagesInjections, slotBudgetPressures } = executor.getSnapshot().sharedState;
      expect(messagesInjections).toMatchObject([{ rawContent: input.messages[0]!.content }]);
      expect(slotBudgetPressures).toHaveLength(1);
    }
    expect(warn).toHaveBeenCalledTimes(1);
  } finally {
    warn.mockRestore();
  }
});
