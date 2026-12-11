import { Agent } from '../../src/index.js';
import { mock } from '../../src/doors/providers.js';
import { defineSkill, skillGraph } from '../../src/doors/context.js';
import { promptBreakdownAt } from '../../src/observe.js';
import { isCliEntry, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'observability/30-prepared-prompt-breakdown',
  title: 'Compare two questions using the same skill',
  group: 'observability',
  description: 'Measure the prepared request for each question using counts only.',
  defaultInput: null,
  providerSlots: [],
  tags: ['observability', 'recording', 'context'],
};

// #region questions
export async function run() {
  const guide = defineSkill({
    id: 'comparison',
    description: 'Compare two readings.',
    body: 'Use the same units for both readings.',
  });
  const agent = Agent.create({ provider: mock({ reply: 'Ready.' }), model: 'mock' })
    .system('Answer concisely.')
    .skillGraph(skillGraph().entry(guide).build())
    .build();
  try {
    for (const message of [
      'Compare June and July.',
      'Compare the adjusted June and July readings.',
    ]) {
      await agent.run({ message });
      const report = promptBreakdownAt(agent.getSnapshot(), 1);
      if (report.status === 'measured')
        console.log(report.call, report.total, report.components, report.unassigned);
    }
  } finally {
    await agent.shutdown();
  }
}
// #endregion questions

if (isCliEntry(import.meta.url))
  run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
