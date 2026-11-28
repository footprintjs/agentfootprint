import type { FlowChart, FlowchartCheckpoint } from 'footprintjs';
import {
  flowchartAsTool,
  isPaused,
  runbookAsTool,
  type Agent,
  type AgentInput,
  type RunbookAsToolOptions,
} from '../../../src/index.js';
import { approvalQuestions } from './finance.js';

// #region register-finance
export function registerFinance(
  chart: FlowChart,
  wrapper: 'runbook' | 'chart',
  implementation = 'offline-finance-policy-v1',
  resultPolicy?: NonNullable<RunbookAsToolOptions['nestedApproval']>['resultPolicy'],
) {
  const options = {
    name: 'finance',
    description: 'Review a refund and return the Finance receipt',
    nestedApproval: {
      implementation,
      resultPolicy,
      projectQuestion(data: unknown) {
        if (data === null || typeof data !== 'object' || !('question' in data)) return;
        // Allow only the two customer-safe questions defined by this chart.
        return data.question === approvalQuestions[0] || data.question === approvalQuestions[1]
          ? data.question
          : undefined;
      },
    },
  };

  return wrapper === 'chart'
    ? flowchartAsTool({
        ...options,
        flowchart: chart,
        resultMapper: ({ values }) => JSON.stringify(values.report ?? {}),
      })
    : runbookAsTool({ ...options, procedure: () => chart });
}
// #endregion register-finance

// #region continue-finance
type VerifiedIdentity = NonNullable<AgentInput['identity']>;
type Reply = { requestId: string; answer: { approved: boolean } };
type SavedApproval = { requestId: string; checkpoint: FlowchartCheckpoint };
type SavePrivate = (wait: SavedApproval) => Promise<void>;

async function presentFinance(
  outcome: Awaited<ReturnType<Agent['run']>>,
  savePrivate: SavePrivate,
) {
  if (!isPaused(outcome)) return { kind: 'done', output: outcome } as const;

  const offer = outcome.pauseData as {
    reason?: unknown;
    expects?: { kind?: unknown; requestId?: unknown };
  } | null;
  const requestId = offer?.expects?.requestId;
  if (
    offer?.expects?.kind !== 'nested-tool-approval' ||
    typeof requestId !== 'string' ||
    typeof offer.reason !== 'string'
  )
    throw new Error('Expected a Finance approval.');

  await savePrivate({ requestId, checkpoint: outcome.checkpoint });
  return { kind: 'waiting', question: offer.reason, requestId } as const;
}

export async function startFinance(agent: Agent, identity: VerifiedIdentity, save: SavePrivate) {
  const result = await agent.run(
    { message: 'Check VIP and obtain Finance approval', identity },
    { redact: { keys: ['internal'] } },
  );
  return presentFinance(result, save);
}

export async function resumeFinance(
  agent: Agent,
  current: SavedApproval,
  reply: Reply,
  identity: VerifiedIdentity,
  save: SavePrivate,
) {
  if (reply.requestId !== current.requestId) throw new Error('That approval is no longer current.');
  const result = await agent.resume(current.checkpoint, reply, { identity });
  return presentFinance(result, save);
}
// #endregion continue-finance
