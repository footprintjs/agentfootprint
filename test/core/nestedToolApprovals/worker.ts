import { register } from 'node:module';
import { FlowChartExecutor, flowChart, type FlowchartCheckpoint } from 'footprintjs';
import {
  Agent,
  allow,
  askHuman,
  defineTool,
  flowchartAsTool,
  isPaused,
  runbookAsTool,
  type ToolResultContext,
  type ToolResultMiddleware,
} from '../../../src/index.js';
import { mock } from '../../../src/llm-providers.js';
import { registerFinance, resumeFinance, startFinance } from './financeGuide.js';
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
  nested?: boolean;
  missingChildContinuation?: boolean;
  longGate?: boolean;
  original?: boolean;
  implementation?: string;
  captureRefusal?: boolean;
  policyName?: string;
  policyReplacement?: 'unattested' | 'new-revision';
  guide?: { currentRequestId?: string };
  checkpoint?: FlowchartCheckpoint;
  answer?: unknown;
};

const raw = process.env.AF_NESTED_APPROVAL_FIXTURE;
if (raw === undefined) throw new Error('Missing nested-tool fixture input');
const input = JSON.parse(raw) as Input;
// The supported engine exports this subpath. Hide only that import in this fresh process.
if (input.missingChildContinuation) {
  const loader = `
    export function resolve(specifier, context, nextResolve) {
      if (specifier === 'footprintjs/child-continuation') {
        throw new Error('ERR_PACKAGE_PATH_NOT_EXPORTED: node_modules/footprintjs');
      }
      return nextResolve(specifier, context);
    }
  `;
  register('data:text/javascript,' + encodeURIComponent(loader));
}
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

function wrappedFinance(
  variant: Exclude<Variant, 'mounted'>,
  policy: { readonly middleware: ToolResultMiddleware; readonly revision: string },
) {
  const definition = { name: 'finance', description: 'Read the synthetic Finance result' };
  if (input.nested && variant !== 'plain-agent') {
    return registerFinance(
      financeChart(counts, input.requireApprovals, true, input.longGate),
      variant,
      input.implementation,
      [policy],
    );
  }
  switch (variant) {
    case 'chart':
      return flowchartAsTool({
        ...definition,
        flowchart: financeChart(counts, input.requireApprovals, input.nested),
        resultMapper: (snapshot) => JSON.stringify((snapshot.values as FinanceState).report),
      });
    case 'runbook':
      return runbookAsTool({
        ...definition,
        procedure: () => financeChart(counts, input.requireApprovals, input.nested),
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
  let sawPrivateModelInput = false;
  const recorded: unknown[] = [];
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
      if (input.nested) {
        sawPrivateModelInput ||=
          /PRIVATE_FINANCE_CHECKPOINT|RAW_APPROVAL|offline-finance-policy-v1/.test(
            JSON.stringify(request),
          );
      }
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
  const hostRule: ToolResultMiddleware = Object.freeze({
    name: input.policyName ?? 'label completed Finance result',
    onToolResult({ toolName, result, error }: ToolResultContext) {
      afterResults.push(toolName);
      if (toolName !== 'finance' || error === true || variant === 'plain-agent' || input.original)
        return allow();
      const raw = typeof result === 'string' ? result : JSON.stringify(result);
      return allow('served:' + raw, 'labelled by the offline result policy');
    },
  });
  const actualRule =
    input.policyReplacement === undefined
      ? hostRule
      : Object.freeze({
          ...hostRule,
          onToolResult() {
            afterResults.push('finance');
            return allow();
          },
        });
  const policy = {
    middleware: input.policyReplacement === 'unattested' ? hostRule : actualRule,
    revision:
      input.policyReplacement === 'new-revision'
        ? 'finance-result-v2'
        : input.original
        ? 'finance-original-v1'
        : 'finance-rewrite-v1',
  };
  const agent = Agent.create({ provider, model: 'mock', reactMode: 'dynamic', maxIterations: 3 })
    .tool(
      defineTool({
        name: 'vip_lookup',
        description: 'Read the fixture VIP flag',
        execute: () => lookupVip(counts),
      }),
    )
    .tool(wrappedFinance(variant, policy))
    .toolMiddleware(actualRule)
    .build();
  agent.on('*', ({ type, payload }) => {
    if (input.nested || variant === 'plain-agent') recorded.push({ type, payload });
    if (type === 'agentfootprint.stream.tool_end') {
      settlements.push({ id: payload.toolCallId, errored: payload.error === true });
    }
  });

  const evidenceOf = () => ({
    providerCalls,
    sawPrivateModelInput,
    toolRows,
    afterResults,
    settlements,
    recorded,
    ...(input.nested && { snapshot: agent.getSnapshot() }),
  });
  try {
    if (input.guide !== undefined) {
      let saved: FlowchartCheckpoint | undefined;
      const save = async ({ checkpoint }: { checkpoint: FlowchartCheckpoint }) => {
        saved = structuredClone(checkpoint);
      };
      const publicState =
        input.checkpoint === undefined
          ? await startFinance(agent, identity, save)
          : await resumeFinance(
              agent,
              { requestId: input.guide.currentRequestId!, checkpoint: input.checkpoint },
              input.answer as Parameters<typeof resumeFinance>[2],
              identity,
              save,
            );
      return {
        kind: publicState.kind === 'waiting' ? 'paused' : 'done',
        checkpoint: saved,
        publicState,
        ...evidenceOf(),
      };
    }
    const result =
      input.checkpoint === undefined
        ? await agent.run(
            { message: 'Check VIP and obtain Finance approval', identity },
            input.nested ? { redact: { keys: ['privateFinance'] } } : undefined,
          )
        : await agent.resume(input.checkpoint, input.answer, { identity });
    if (input.captureRefusal) throw new Error('Fixture expected Agent.resume to refuse.');
    const evidence = evidenceOf();
    return isPaused(result)
      ? { kind: 'paused', question: result.pauseData, checkpoint: result.checkpoint, ...evidence }
      : { kind: 'done', output: result, ...evidence };
  } catch (error) {
    if (!input.captureRefusal || !(error instanceof Error)) throw error;
    return { kind: 'refused', error: error.message, ...evidenceOf() };
  } finally {
    await agent.shutdown();
  }
}

const result = input.variant === 'mounted' ? await runMounted() : await runAgent(input.variant);
console.log(JSON.stringify({ ...result, counts, pid: process.pid }));
