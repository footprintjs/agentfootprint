/** Private transport boundary; not a replay event or a provider capability. */
import { readAttestedChunkUsage, readAttestedResponseUsage } from './responseUsage.js';
import type {
  LLMCallHooks,
  LLMChunk,
  LLMMessage,
  LLMRequest,
  LLMResponse,
  ReportedUsage,
} from './types.js';

// Symbol.for follows the private inner-run/tool-session seams: a CJS wrapper
// and an ESM caller in one process see the same hook, never a wire field.
const REQUEST_OBSERVER = Symbol.for('agentfootprint.requestObserver');
const ATTEMPT_OBSERVER = Symbol.for('agentfootprint.requestAttemptObserver');
const ACTIVE_ATTEMPT = Symbol.for('agentfootprint.activeRequestAttempt');
const USAGE_ATTEMPT = Symbol.for('agentfootprint.usageAttemptObserver');
const CACHE_COMMAND = Symbol.for('agentfootprint.cacheCommandObserver');

export type CacheCommandReason =
  | 'route-unresolved'
  | 'no-markers'
  | 'boundaries-rejected'
  | 'prepared';

export interface CacheCommandPreparation {
  readonly operation: 'Converse' | 'ConverseStream';
  readonly reason: CacheCommandReason;
  readonly points: number;
  readonly fallbackFrom?: symbol;
}

export interface CacheCommandTicket {
  readonly id: symbol;
  response(response: LLMResponse): void;
}

export type CacheCommandObserver = (
  command: CacheCommandPreparation,
) => CacheCommandTicket | undefined;

export type RequestSettlement = 'response' | 'no-response' | 'failed' | 'not-dispatched';

export type RequestAttemptObservation =
  | {
      readonly kind: 'start';
      readonly id: symbol;
      readonly parent?: symbol;
      readonly request: LLMRequest;
    }
  | { readonly kind: 'prepare'; readonly id: symbol; readonly request: LLMRequest }
  | { readonly kind: 'redirect'; readonly id: symbol }
  | {
      readonly kind: 'settle';
      readonly id: symbol;
      readonly settlement: RequestSettlement;
      readonly request: LLMRequest;
    };

export type UsageAttemptObservation =
  | {
      readonly kind: 'start';
      readonly id: symbol;
      readonly parent?: symbol;
      readonly provider: string;
      readonly model: string;
    }
  | {
      readonly kind: 'settle';
      readonly id: symbol;
      readonly settlement: RequestSettlement;
      readonly responseUsage?: ReportedUsage;
    };

type UsageAttemptObserver = (event: UsageAttemptObservation) => LLMCallHooks['onUsageReported'];

export function observeUsageAttempts(
  hooks: LLMCallHooks,
  observe: UsageAttemptObserver,
): LLMCallHooks {
  return { ...hooks, [USAGE_ATTEMPT]: observe } as ObservedHooks;
}

const CITATION_OFFER = Symbol.for('agentfootprint.requestCitationOffer');

export interface CitationWireBody {
  readonly source: LLMMessage;
  readonly body: string;
  /** One-based position among tool result blocks in the submitted request. */
  readonly blockNumber: number;
}

interface PendingCitationOffer {
  readonly instruction: string;
  accept(response: LLMResponse): void;
}

type CitationOfferObserver = (
  rows: readonly CitationWireBody[],
) => PendingCitationOffer | undefined;

type ObservedHooks = LLMCallHooks & {
  readonly [REQUEST_OBSERVER]?: (request: LLMRequest) => void;
  readonly [USAGE_ATTEMPT]?: UsageAttemptObserver;
  readonly [ATTEMPT_OBSERVER]?: (observation: RequestAttemptObservation) => void;
  readonly [ACTIVE_ATTEMPT]?: { readonly id: symbol; readonly refuse: () => void };
  readonly [CITATION_OFFER]?: CitationOfferObserver;
  readonly [CACHE_COMMAND]?: CacheCommandObserver;
};

/** Attach a run-local observer without adding a public/model-facing hook. */
export function observeRequests(
  hooks: LLMCallHooks,
  observer: (request: LLMRequest) => void,
): LLMCallHooks {
  return { ...hooks, [REQUEST_OBSERVER]: observer } as ObservedHooks;
}

/** Attach the library's request-local offer builder without adding a wire or public hook. */
export function observeCitationOffers(
  hooks: LLMCallHooks,
  observe: CitationOfferObserver,
): LLMCallHooks {
  const observed: ObservedHooks = { ...hooks, [CITATION_OFFER]: observe };
  return observed;
}

/** Called only by an encoder that can attest to its final tool result blocks. */
export function prepareCitationOffer(
  hooks: LLMCallHooks | undefined,
  rows: readonly CitationWireBody[],
): PendingCitationOffer | undefined {
  return (hooks as ObservedHooks | undefined)?.[CITATION_OFFER]?.(rows);
}

export function observesCitationOffers(hooks: LLMCallHooks | undefined): boolean {
  return (hooks as ObservedHooks | undefined)?.[CITATION_OFFER] !== undefined;
}

/** Observe attempt pairing on the same private hook as request preparation. */
export function observeRequestAttempts(
  hooks: LLMCallHooks,
  observer: (observation: RequestAttemptObservation) => void,
): LLMCallHooks {
  return { ...hooks, [ATTEMPT_OBSERVER]: observer } as ObservedHooks;
}

/** Observe prepared commands inside the existing provider attempt lifetime. */
export function observeCacheCommands(
  hooks: LLMCallHooks,
  observer: CacheCommandObserver,
): LLMCallHooks {
  const observed: ObservedHooks = { ...hooks, [CACHE_COMMAND]: observer };
  return observed;
}

/** A prepared command is local evidence; the SDK's eventual wire is unknown. */
export function prepareCacheCommand(
  hooks: LLMCallHooks | undefined,
  command: CacheCommandPreparation,
): CacheCommandTicket | undefined {
  return (hooks as ObservedHooks | undefined)?.[CACHE_COMMAND]?.(command);
}

/** Only a boundary that refused before entering its provider can file this. */
export function refuseObservedRequest(hooks: LLMCallHooks | undefined): void {
  (hooks as ObservedHooks | undefined)?.[ACTIVE_ATTEMPT]?.refuse();
}

/** A leaf owns these hooks only until its promise/iterator settles. */
export function requestAttempt(
  hooks: LLMCallHooks | undefined,
  request: LLMRequest,
  provider?: string,
): {
  readonly hooks: LLMCallHooks | undefined;
  readonly observeChunk?: (chunk: LLMChunk, fromRead?: boolean, captured?: LLMResponse) => void;
  close(settlement?: RequestSettlement, response?: LLMResponse): void;
} {
  const prior = hooks as ObservedHooks | undefined;
  const observer = prior?.[REQUEST_OBSERVER];
  const attempts = prior?.[ATTEMPT_OBSERVER];
  const offers = prior?.[CITATION_OFFER];
  const cacheCommands = prior?.[CACHE_COMMAND];
  const usage = prior?.[USAGE_ATTEMPT];
  // Off-mode keeps the original hook object and all its behavior unchanged.
  if (
    observer === undefined &&
    attempts === undefined &&
    offers === undefined &&
    usage === undefined &&
    cacheCommands === undefined
  )
    return {
      hooks,
      close() {
        /* No observer lifetime exists off-mode. */
      },
    };
  observer?.(request);
  let active = true;
  const id = attempts === undefined && usage === undefined ? undefined : Symbol();
  const parent = prior?.[ACTIVE_ATTEMPT]?.id;
  if (id !== undefined) attempts?.({ kind: 'start', id, parent, request });
  const report =
    id === undefined
      ? undefined
      : usage?.({
          kind: 'start',
          id,
          parent,
          provider: provider ?? '',
          model: request.model,
        });
  let refused = false;
  let responded = false;
  let usageCallbackArrived = false;
  let delegatedUsage = false;
  let responseUsage: ReportedUsage | undefined;
  const mayUseResponse = () =>
    report !== undefined &&
    !usageCallbackArrived &&
    !delegatedUsage &&
    !refused &&
    request.signal?.aborted !== true;
  const captureResponseUsage = (response: LLMResponse) => {
    if (mayUseResponse()) responseUsage = readAttestedResponseUsage(response);
  };
  let effective = request;
  const scoped: ObservedHooks = {
    ...hooks,
    ...(usage !== undefined && {
      [USAGE_ATTEMPT]: (event: UsageAttemptObservation) => {
        if (!active) return undefined;
        // A wrapper's response represents a descendant. Even an unsettled or
        // over-limit descendant prevents the wrapper from claiming its usage.
        if (event.kind === 'start') delegatedUsage = true;
        const reportChild = usage(event);
        if (reportChild === undefined) return undefined;
        return (value) => {
          if (active) reportChild(value);
        };
      },
      onUsageReported: (value) => {
        if (!active) return;
        usageCallbackArrived = true;
        report?.(value);
      },
    }),
    ...(cacheCommands !== undefined && {
      [CACHE_COMMAND]: (command: CacheCommandPreparation) => {
        if (!active) return undefined;
        const ticket = cacheCommands(command);
        if (ticket === undefined) return undefined;
        let observedResponse = false;
        return {
          id: ticket.id,
          response(response: LLMResponse) {
            if (!active || observedResponse) return;
            observedResponse = true;
            ticket.response(response);
          },
        };
      },
    }),
    ...(observer !== undefined && {
      [REQUEST_OBSERVER]: (next: LLMRequest) => {
        if (active) observer(next);
      },
    }),
    ...(offers !== undefined && {
      [CITATION_OFFER]: (rows: readonly CitationWireBody[]) => {
        if (!active) return undefined;
        const offer = offers(rows);
        if (offer === undefined) return undefined;
        let accepted = false;
        return {
          instruction: offer.instruction,
          accept(response: LLMResponse) {
            if (!active || accepted) return;
            accepted = true;
            offer.accept(response);
          },
        };
      },
    }),
    ...(id !== undefined && {
      [ATTEMPT_OBSERVER]: (next: RequestAttemptObservation) => {
        if (active) attempts?.(next);
      },
      [ACTIVE_ATTEMPT]: {
        id,
        refuse: () => {
          if (active) refused = true;
        },
      },
    }),
    ...((hooks?.onResilience !== undefined || attempts !== undefined || usage !== undefined) && {
      onResilience: (report) => {
        if (!active) return;
        if (report.kind === 'fell-back' || report.kind === 'retried') {
          delegatedUsage = true;
          if (id !== undefined) attempts?.({ kind: 'redirect', id });
        }
        hooks?.onResilience?.(report);
      },
    }),
    onReplayPrepared: (preparation) => {
      if (!active) return;
      hooks?.onReplayPrepared?.(preparation);
      if (id !== undefined) {
        effective = preparation.request;
        attempts?.({ kind: 'prepare', id, request: preparation.request });
      }
    },
  };
  return {
    hooks: scoped,
    ...((attempts !== undefined || usage !== undefined) && {
      observeChunk(chunk: LLMChunk, fromRead = true, captured?: LLMResponse) {
        if (!active || !chunk.done) return;
        const response = captured ?? chunk.response;
        if (response === undefined) return;
        if (fromRead && !responded && mayUseResponse())
          responseUsage = readAttestedChunkUsage(chunk, response);
        responded = true;
      },
    }),
    close(settlement = 'failed', response) {
      if (!active) return;
      active = false;
      if (id !== undefined) {
        const outcome = refused ? 'not-dispatched' : responded ? 'response' : settlement;
        if (outcome === 'response' && response !== undefined && !responded)
          captureResponseUsage(response);
        attempts?.({ kind: 'settle', id, settlement: outcome, request: effective });
        usage?.({
          kind: 'settle',
          id,
          settlement: outcome,
          ...(outcome === 'response' &&
            responseUsage !== undefined &&
            mayUseResponse() && {
              responseUsage,
            }),
        });
      }
    },
  };
}
