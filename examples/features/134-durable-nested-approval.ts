/**
 * Durable nested approval in a local standing host.
 * Uses a scripted provider, a fake receipt and an in-process transport.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { flowChart } from 'footprintjs';
import { fileArtifacts, runbookAsTool } from '../../src/index.js';
import { mock } from '../../src/llm-providers.js';
import { sqliteApprovalSessions, standingAgent } from '../../src/hosting/index.js';
import type { AgentHost, HostHandler, HostRequest } from '../../src/hosting/index.js';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'features/134-durable-nested-approval',
  title: 'Claim a nested approval in a SQLite standing host',
  group: 'features',
  description:
    'An authenticated local host claims a runbook approval and projects its fake service receipt.',
  defaultInput: 'Review the refund',
  providerSlots: [],
  tags: ['features', 'hosting', 'approval'],
};

export async function run(input: string): Promise<string> {
  const { Agent } = await import('../../src/index.js');
  const directory = await mkdtemp(join(tmpdir(), 'af-durable-approval-example-'));
  // #region durable-host
  const receipts = new Map<string, { effectKey: string; receiptId: string }>();
  const archive = fileArtifacts({ directory: join(directory, 'recordings') });
  let saved:
    | Parameters<
        NonNullable<import('../../src/hosting/index.js').SqliteApprovalSessions['readApproval']>
      >[0]
    | undefined;
  const sessions = sqliteApprovalSessions({
    history: {
      store: archive,
      recording(address) {
        // Capture only the trusted local demonstration's address.
        if (address.userId !== 'manager' || address.sessionId !== 'finance') return false;
        saved = address;
        return true;
      },
      historicalService: ({ userId }) => userId === 'manager',
    },
    file: join(directory, 'approvals.sqlite'),
    authorize: ({ userId }) => userId === 'manager',
    effect: {
      revision: 'demo-refund-v1',
      async dispatch(effectKey) {
        const receipt = { effectKey, receiptId: globalThis.crypto.randomUUID() };
        receipts.set(effectKey, receipt); // Use an authoritative external service in a real host.
        return receipt;
      },
      async lookup(effectKey) {
        return receipts.get(effectKey);
      },
      project: ({ receiptId }) => 'Refund receipt ' + receiptId,
    },
  });
  const refund = flowChart<{ approved: boolean; report?: string }>(
    'Start review',
    (scope) => {
      scope.approved = false;
    },
    'start',
  )
    .addPausableFunction(
      'Approve refund',
      {
        execute: () => ({ question: 'Approve this refund?' }),
        resume: (scope, answer) => {
          scope.approved = (answer as { approved?: boolean }).approved === true;
        },
      },
      'approve',
    )
    .addFunction(
      'Apply approved refund',
      async (scope) => {
        scope.report = scope.approved ? await sessions.runEffect() : 'Refund denied';
      },
      'apply',
    )
    .build();
  const tool = runbookAsTool({
    name: 'finance',
    description: 'Review a refund',
    procedure: () => refund,
    nestedApproval: {
      implementation: 'demo-finance-v1',
      projectQuestion: () => 'Approve this refund?',
    },
  });
  // #endregion durable-host
  const agent = Agent.create({
    model: 'mock',
    artifacts: { store: archive, recordings: true },
    reactMode: 'dynamic',
    redact: { keys: ['internal'] },
    provider: mock({
      replies: [
        { toolCalls: [{ id: 'refund', name: 'finance', args: {} }] },
        { content: 'Finance review finished.' },
      ],
    }),
  })
    .tool(tool)
    .build();
  let handle: HostHandler | undefined;
  const transport: AgentHost = {
    name: 'in-process durable demonstration',
    capabilities: [],
    async serve(handler) {
      handle = handler;
      return {
        async close() {
          handle = undefined;
        },
      };
    },
  };
  const server = await standingAgent({
    agent,
    host: transport,
    sessions,
    identity: {
      async verify(token) {
        if (token !== 'demo-only') throw new Error('invalid demo credential');
        return { userId: 'manager' };
      },
    },
  });
  try {
    const request = async (message: HostRequest): Promise<string> => {
      const handler = handle;
      if (!handler) throw new Error('Host closed');
      return new Promise<string>((resolve, reject) => {
        void Promise.resolve(
          handler(message, {
            complete: resolve,
            fail: reject,
            awaiting(pending) {
              const offer = pending.pauseData as { expects?: { requestId?: string } };
              if (!offer.expects?.requestId) return reject(new Error('No approval address'));
              resolve(offer.expects.requestId);
            },
          }),
        ).catch(reject);
      });
    };
    const common = { sessionId: 'finance', headers: { authorization: 'Bearer demo-only' } };
    const requestId = await request({ ...common, input });
    const answer = await request({
      ...common,
      input: '',
      decision: { requestId, answer: { approved: true } },
    });
    // #region history
    if (!saved) throw new Error('No saved recording');
    const proof = await sessions.readApproval?.(saved);
    if (proof?.status !== 'accepted') throw new Error('Approval unavailable');
    // #endregion history
    return answer;
  } finally {
    await server.close();
    await agent.shutdown();
    sessions.close();
    await rm(directory, { recursive: true, force: true });
  }
}
if (isCliEntry(import.meta.url)) {
  run(meta.defaultInput ?? '')
    .then(printResult)
    .catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    });
}
