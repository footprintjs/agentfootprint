import { copyJson, ownData } from '../../lib/boundedJson.js';
import { lazyRequire } from '../../lib/lazyRequire.js';
import type { SessionLifecycle } from '../types.js';
import { approvalBinding, approvalDecision, DurableApprovalError } from './binding.js';
import { openApprovalDatabase } from './sqlite.js';
import { historyPort, type PendingProof } from './history.js';
import type {
  ApprovalClaim,
  DurableApprovalPort,
  DurableApprovalReceipt,
  SqliteApprovalSessions,
  SqliteApprovalSessionsOptions,
} from './types.js';

const ports = new WeakMap<SessionLifecycle, DurableApprovalPort>();
const DURABLE_RECEIPT_WITHHELD = 'The approval result is unavailable.';
const APPROVAL_AUTHORITY_UNAVAILABLE = 'Approval authorization is temporarily unavailable.';

type Authority = 'allowed' | 'denied' | 'unavailable';

function requireAuthority(authority: Authority): void {
  if (authority !== 'allowed')
    throw new DurableApprovalError(
      authority === 'unavailable' ? APPROVAL_AUTHORITY_UNAVAILABLE : undefined,
    );
}

function receiptRefusal(authority: Authority): string | undefined {
  if (authority === 'unavailable') return APPROVAL_AUTHORITY_UNAVAILABLE;
  return authority === 'denied' ? DURABLE_RECEIPT_WITHHELD : undefined;
}

export function durableApprovalPort(store: SessionLifecycle): DurableApprovalPort | undefined {
  return ports.get(store);
}

interface ActiveAnswer extends PendingProof {
  readonly claim: ApprovalClaim;
  readonly recovered?: DurableApprovalReceipt;
  active: boolean;
  invokedEffect: boolean;
  acceptedEffect: boolean;
}

function receiptFor(value: unknown, claim: ApprovalClaim): DurableApprovalReceipt {
  const record = copyJson(value, 64 * 1024, true, 16);
  const { effectKey, receiptId, data } = ownData(record, ['effectKey', 'receiptId', 'data']);
  if (
    effectKey !== claim.effectKey ||
    typeof receiptId !== 'string' ||
    receiptId.length === 0 ||
    receiptId.length > 256 ||
    (claim.receiptId !== null && claim.receiptId !== receiptId)
  )
    throw new DurableApprovalError();
  return { effectKey: claim.effectKey, receiptId, ...(data !== undefined && { data }) };
}

/**
 * An opt-in, authenticated standing-host store for one local SQLite file.
 * The configured effect must supply a stable, authoritative receipt and a safe projection.
 */
export function sqliteApprovalSessions(
  options: SqliteApprovalSessionsOptions,
): SqliteApprovalSessions {
  const { file, authorize, effect } = options;
  const { revision, dispatch, lookup, project } = effect;
  if (
    typeof authorize !== 'function' ||
    typeof dispatch !== 'function' ||
    typeof lookup !== 'function' ||
    typeof project !== 'function' ||
    typeof revision !== 'string' ||
    revision.trim().length === 0 ||
    revision.length > 256
  )
    throw new TypeError('Durable approvals require authorization and a versioned effect service.');

  const { AsyncLocalStorage } = lazyRequire<typeof import('node:async_hooks')>('node:async_hooks');
  const context = new AsyncLocalStorage<ActiveAnswer>();
  const database = openApprovalDatabase(file);
  async function authority(
    claim: Pick<ApprovalClaim, 'userId' | 'sessionId'>,
    phase: 'claim' | 'dispatch' | 'serve',
  ): Promise<Authority> {
    try {
      const granted = await authorize({ userId: claim.userId, sessionId: claim.sessionId, phase });
      return granted === true ? 'allowed' : 'denied';
    } catch {
      // The application owns private diagnostics. The host only sees the category.
      return 'unavailable';
    }
  }

  const history =
    options.history &&
    historyPort(
      options.history,
      () => context.getStore(),
      database.historyRow,
      revision,
      async (address) => (await authority(address, 'serve')) === 'allowed',
      async (key, id) => {
        const receipt = await lookup(key);
        return receipt?.effectKey === key && receipt.receiptId === id;
      },
    );
  const sessions: SqliteApprovalSessions = {
    ...(history && { readApproval: history.read }),
    hydrate: async (id) => database.envelope(id),
    persist: async (id, envelope) => {
      const answer = context.getStore();
      if (answer && !answer.active) throw new DurableApprovalError();
      database.persist(id, envelope, answer?.claim, revision, answer?.witness);
    },
    async runEffect() {
      const answer = context.getStore();
      if (!answer?.active || answer.invokedEffect || !answer.claim.approved)
        throw new DurableApprovalError();
      answer.invokedEffect = true;
      const { claim } = answer;
      let receipt = answer.recovered;
      if (receipt === undefined) {
        requireAuthority(await authority(claim, 'dispatch'));
        if (!answer.active) throw new DurableApprovalError();
        claim.signal?.throwIfAborted();
        database.sent(claim);
        try {
          receipt = receiptFor(await dispatch(claim.effectKey), claim);
        } catch {
          throw new DurableApprovalError('The effect is pending reconciliation.');
        }
      }
      if (!answer.active) throw new DurableApprovalError();
      database.accept(claim, receipt.receiptId);
      answer.acceptedEffect = true;
      const refused = receiptRefusal(await authority(claim, 'serve'));
      database.assertServable(claim);
      if (!answer.active) return DURABLE_RECEIPT_WITHHELD;
      if (refused !== undefined) return refused;
      let output: string;
      try {
        output = project(receipt);
      } catch {
        throw new DurableApprovalError();
      }
      if (typeof output !== 'string' || output.length > 16 * 1024) throw new DurableApprovalError();
      history?.accepted(answer, receipt.receiptId);
      return output;
    },
    prepareRecovery: database.prepareRecovery,
    close: database.close,
  };

  ports.set(sessions, {
    ...(history && { bind: history.bind, finalize: history.finalize }),
    closed: database.closed,
    async answer(sessionId, userId, paused, input, signal, prepare, continueAnswer) {
      const binding = approvalBinding(paused);
      if (!binding) throw new DurableApprovalError();
      const decision = approvalDecision(input, binding);
      requireAuthority(await authority({ sessionId, userId }, 'claim'));
      signal?.throwIfAborted();
      const claim = database.claim(
        sessionId,
        userId,
        JSON.stringify(binding),
        decision,
        revision,
        signal,
      );
      let prepared: Awaited<ReturnType<typeof prepare>>;
      try {
        prepared = await prepare();
      } catch (error) {
        // This boundary has not entered native resume or touched the service.
        database.rejectBeforeResume(claim);
        throw error;
      }
      let recovered: DurableApprovalReceipt | undefined;
      if (claim.recovery) {
        try {
          const observed = await lookup(claim.effectKey);
          if (observed === undefined)
            throw new DurableApprovalError('The effect is pending reconciliation.');
          recovered = receiptFor(observed, claim);
        } catch (error) {
          database.deferRecovery(claim);
          throw error instanceof DurableApprovalError
            ? error
            : new DurableApprovalError('The effect is pending reconciliation.');
        }
      }
      const answer: ActiveAnswer = {
        claim,
        active: true,
        invokedEffect: false,
        acceptedEffect: false,
        ...(recovered !== undefined && { recovered }),
      };
      try {
        await context.run(answer, () => continueAnswer(decision, prepared));
      } finally {
        answer.active = false;
      }
    },
    async receiptReplyRefusal() {
      const answer = context.getStore();
      if (answer?.acceptedEffect !== true) return;
      const refused = receiptRefusal(await authority(answer.claim, 'serve'));
      if (!answer.active || !database.currentGeneration(answer.claim))
        return DURABLE_RECEIPT_WITHHELD;
      return refused;
    },
  });
  return sessions;
}
