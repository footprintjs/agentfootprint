import { flowChart, type PausableHandler } from 'footprintjs';

export const identity = { principal: 'support-fixture', conversationId: 'nested-approval' };
export const financeReceipt = 'refund-receipt:order-104';
export const vipResult = 'VIP verified';
export const approvalQuestions = [
  'Approve the threshold exception?',
  'Authorize the synthetic refund?',
] as const;

export type FinanceCounters = {
  lookup: number;
  orderRead: number;
  gateEntries: number;
  answers: number;
  effects: number;
};

export type FinanceState = {
  orderId?: string;
  total?: number;
  thresholdApproved?: boolean;
  refundApproved?: boolean;
  report?: { effectReceipt: string };
};

export function lookupVip(counts: FinanceCounters): string {
  counts.lookup += 1;
  return vipResult;
}

export function financeChart(
  counts: FinanceCounters,
  requireApprovals: boolean,
  privatePause = false,
  longGate = false,
  refund?: () => Promise<string>,
) {
  function gate(
    question: string,
    decision: 'thresholdApproved' | 'refundApproved',
  ): PausableHandler<FinanceState> {
    return {
      execute(scope) {
        if (!requireApprovals) {
          scope[decision] = true;
          return;
        }
        counts.gateEntries += 1;
        return privatePause ? { question, internal: 'PRIVATE_FINANCE_CHECKPOINT' } : { question };
      },
      resume(scope, input: unknown) {
        counts.answers += 1;
        scope[decision] = (input as { approved?: boolean } | undefined)?.approved === true;
      },
    };
  }

  return flowChart<FinanceState>(
    'Read order and check the approval threshold',
    (scope) => {
      counts.orderRead += 1;
      scope.orderId = 'order-104';
      scope.total = 140;
    },
    'read-order',
  )
    .addPausableFunction(
      'Threshold review',
      gate(approvalQuestions[0], 'thresholdApproved'),
      longGate ? 'threshold-review-'.padEnd(120, 't') : 'threshold-review',
    )
    .addPausableFunction(
      'Refund authorization',
      gate(approvalQuestions[1], 'refundApproved'),
      longGate ? 'refund-authorization-'.padEnd(120, 'r') : 'refund-authorization',
    )
    .addFunction(
      'Issue a synthetic refund receipt',
      (scope) => {
        if (scope.thresholdApproved && scope.refundApproved && scope.total === 140) {
          counts.effects += 1;
          if (refund !== undefined)
            return refund().then((effectReceipt) => {
              scope.report = { effectReceipt };
            });
          scope.report = { effectReceipt: financeReceipt };
        }
      },
      'refund',
    )
    .build();
}
