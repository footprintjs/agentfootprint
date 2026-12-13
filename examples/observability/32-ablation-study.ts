/** A local first-turn tool policy. No model calls or tool executions. */
import {
  applyAblations,
  createAblationStudy,
  offeredToolCandidates,
  planAblationRuns,
} from '../../src/observe.js';
import { isCliEntry, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'observability/32-ablation-study',
  title: 'Score two decisions from one set of tool removals',
  group: 'observability',
  description: 'Compare tool choice and action using only outcome codes.',
  defaultInput: null,
  providerSlots: [],
  tags: ['observability', 'ablation', 'tools'],
};

// #region study
export async function run() {
  // A fixture with no forced tool or prior calls. Use an authorized capture in a real study.
  const call = { runId: 'run-1', runtimeStageId: 'call-1' };
  const tools = [{ name: 'read.primary' }, { name: 'read.backup' }];
  const event = {
    type: 'agentfootprint.stream.llm_start',
    meta: call,
    payload: { tools, toolsCount: tools.length },
  };
  const menu = offeredToolCandidates([event], call);
  if (menu.state !== 'observed') throw new Error('Missing tool menu.');
  const target = menu.candidates.find((tool) => tool.name === 'read.primary');
  if (!target) throw new Error('Expected tool was absent.');

  const samples = 3;
  const plan = planAblationRuns({ kind: 'removal', checkBaseline: true, samples });
  const study = createAblationStudy({
    mode: 'outcome',
    codes: ['read.primary', 'read.backup', 'ask'],
    scope: () => ({
      scenario: 'lookup',
      authorization: 'reader-1',
      request: 'capture-1',
      adapter: 'offline',
      model: 'first-available',
      settings: 'defaults',
      generation: 'batch-1',
    }),
    beforeRun: ({ runsUsed }) => runsUsed < plan.runs,
    runner: async (specs) => {
      const catalog = tools.map((schema) => ({ schema }));
      const remaining = applyAblations(specs, { tools: catalog }).tools;
      return { outcome: remaining[0]?.schema.name ?? 'ask' };
    },
  });
  try {
    const scores = await study.compare({
      specs: [{ kind: 'tool', ignoredTools: [target.name] }],
      reference: 'read.primary',
      samples,
      answerChanged: {
        tool: (a, b) => a !== b,
        action: (a, b) => a.split('.')[0] !== b.split('.')[0],
      },
    });
    console.log(scores, study.counts());
  } finally {
    study.clear();
  }
}
// #endregion study

if (isCliEntry(import.meta.url))
  run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
