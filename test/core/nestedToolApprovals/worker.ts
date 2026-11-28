import { FlowChartExecutor, flowChart, type FlowchartCheckpoint } from 'footprintjs';
import {
  Agent,
  allow,
  askHuman,
  defineTool,
  flowchartAsTool,
  isPaused,
  runbookAsTool,
} from '../../../src/index.js';
import { mock } from '../../../src/llm-providers.js';
import {
  financeChart,
  identity,
  lookupVip,
  type FinanceCounters,
  type FinanceState,
} from './finance.js';

type Wrapper = 'chart' | 'runbook';
type Variant = Wrapper | 'plain-agent' | 'mounted';
type Input = {
  variant: Variant;
  requireApprovals: boolean;
  checkpoint?: FlowchartCheckpoint;
  answer?: unknown;
};

const raw = process.env.AF_NESTED_APPROVAL_FIXTURE;
if (raw === undefined) throw new Error('Missing nested-tool fixture input');
const input = JSON.parse(raw) as Input;
const counts: FinanceCounters = { lookup: 0, orderRead: 0, gateEntries: 0, answers: 0, effects: 0 };

async function runMounted() {
  const parent = flowChart<{ vip?: string; receipt?: string }>(
    'VIP lookup',
    (scope) => {
      scope.vip = lookupVip(counts);
    },
    'vip',
  )
    .addSubFlowChartNext('finance', financeChart(counts, input.requireApprovals), 'Finance', {
      outputMapper: (state: Record<string, unknown>) => ({
        receipt: (state.report as FinanceState['report'])?.effectReceipt,
      }),
    })
    .build();
  const executor = new FlowChartExecutor(parent);
  if (input.checkpoint === undefined) await executor.run();
  else await executor.resume(input.checkpoint, input.answer);
  const checkpoint = executor.getCheckpoint();
  if (executor.isPaused()) {
    if (checkpoint === undefined) throw new Error('Native mounted pause returned no checkpoint');
    return { kind: 'paused', checkpoint, question: checkpoint.pauseData };
  }
  const { vip, receipt } = executor.getSnapshot().sharedState;
  return { kind: 'done', vip, receipt };
}

function wrappedFinance(variant: Exclude<Variant, 'mounted'>) {
  const definition = { name: 'finance', description: 'Read the synthetic Finance result' };
  switch (variant) {
    case 'chart':
      return flowchartAsTool({
        ...definition,
        flowchart: financeChart(counts, input.requireApprovals),
        resultMapper: (snapshot) => JSON.stringify((snapshot.values as FinanceState).report),
      });
    case 'runbook':
      return runbookAsTool({
        ...definition,
        procedure: () => financeChart(counts, input.requireApprovals),
      });
    case 'plain-agent':
      return defineTool({
        ...definition,
        execute: () => askHuman({ question: 'Enter the ordinary tool value' }),
      });
  }
}

async function runAgent(variant: Exclude<Variant, 'mounted'>) {
  const toolRows: Array<{ id: string | undefined; content: unknown }> = [];
  const afterResults: string[] = [];
  const settlements: Array<{ id: string; errored: boolean }> = [];
  let providerCalls = 0;
  const proposal = {
    toolCalls: [
      { id: 'vip-slot', name: 'vip_lookup', args: {} },
      { id: 'finance-slot', name: 'finance', args: {} },
    ],
  };
  const final = { content: 'Scripted agent finished' };
  const scripted = mock({ replies: input.checkpoint === undefined ? [proposal, final] : [final] });
  const provider = {
    ...scripted,
    complete: (request: Parameters<typeof scripted.complete>[0]) => {
      providerCalls += 1;
      if (providerCalls > 2) throw new Error('Fixture permits only two model calls');
      toolRows.push(
        ...request.messages
          .filter((row) => row.role === 'tool')
          .map((row) => ({
            id: row.toolCallId,
            content: row.content,
          })),
      );
      return scripted.complete(request);
    },
  };
  const agent = Agent.create({ provider, model: 'mock', reactMode: 'dynamic', maxIterations: 3 })
    .tool(
      defineTool({
        name: 'vip_lookup',
        description: 'Read the fixture VIP flag',
        execute: () => lookupVip(counts),
      }),
    )
    .tool(wrappedFinance(variant))
    .toolMiddleware({
      name: 'label completed Finance result',
      onToolResult({ toolName, result, error }) {
        afterResults.push(toolName);
        if (toolName !== 'finance' || error === true || variant === 'plain-agent') return allow();
        const raw = typeof result === 'string' ? result : JSON.stringify(result);
        return allow('served:' + raw, 'labelled by the offline result policy');
      },
    })
    .build();
  agent.on('*', ({ type, payload }) => {
    if (type === 'agentfootprint.stream.tool_end') {
      settlements.push({ id: payload.toolCallId, errored: payload.error === true });
    }
  });

  try {
    const result =
      input.checkpoint === undefined
        ? await agent.run({ message: 'Check VIP and obtain Finance approval', identity })
        : await agent.resume(input.checkpoint, input.answer, { identity });
    const evidence = { providerCalls, toolRows, afterResults, settlements };
    return isPaused(result)
      ? { kind: 'paused', question: result.pauseData, checkpoint: result.checkpoint, ...evidence }
      : { kind: 'done', output: result, ...evidence };
  } finally {
    await agent.shutdown();
  }
}

const result = input.variant === 'mounted' ? await runMounted() : await runAgent(input.variant);
console.log(JSON.stringify({ ...result, counts, pid: process.pid }));
