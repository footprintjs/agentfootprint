import { throwIfAborted } from '../lib/abort.js';
import { frozenCopyOf } from '../lib/frozenCopy.js';
import { forwardCheckpointRoute } from './checkpointRoute.js';
import {
  checkedTurnDataRoute,
  forwardTurnDataRoute,
  openTurnDataWrapper,
  refuseTurnData,
} from './currentTurnData.js';
import { refuseObservedRequest, requestAttempt } from './requestObserver.js';
import type { LLMCallHooks, LLMChunk, LLMProvider, LLMRequest, LLMResponse } from './types.js';

/** One call's inner provider, with the caller's hooks already bound. */
export interface ProviderNext {
  complete(request?: LLMRequest): Promise<LLMResponse>;
  stream?(request?: LLMRequest): AsyncIterable<LLMChunk>;
}

/** Intercept either path. An omitted handler delegates that path unchanged. */
export interface ProviderWrapper {
  readonly name?: string;
  complete?(request: LLMRequest, next: ProviderNext): Promise<LLMResponse>;
  stream?(request: LLMRequest, next: ProviderNext): AsyncIterable<LLMChunk>;
}

/**
 * Wait before a call, inspect its response, or answer locally without sending.
 * Use next.complete() or yield* next.stream() within the handler. The provider
 * retains its declarations and the framework forwards all hooks privately.
 *
 * A wrapper adds no authority to its inner provider. With currentTurnData,
 * handlers receive a frozen view without the transient frame, may delegate
 * once, and must pass that view unchanged or omit the argument. Use withRetry
 * for retries. An ordinary request may be replaced by passing a new request.
 */
export function wrapProvider(inner: LLMProvider, wrapper: ProviderWrapper): LLMProvider {
  const { complete, stream } = wrapper;
  const provider: LLMProvider = {
    name: wrapper.name ?? inner.name,
    ...capabilities(inner),
    async complete(request, hooks) {
      const call = invocation(inner, request, hooks);
      let answered = false;
      try {
        const response = await (complete ? complete(call.view, call.next) : call.next.complete());
        answered = true;
        return response;
      } finally {
        call.close(answered);
      }
    },
  };
  if (stream || inner.stream) {
    provider.stream = async function* (request, hooks) {
      const call = invocation(inner, request, hooks);
      let answered = false;
      try {
        const chunks = stream ? stream(call.view, call.next) : call.next.stream?.();
        if (!chunks) return refuseTurnData();
        for await (const chunk of chunks) {
          if (call.protected && chunk.done) {
            const response = chunk.response;
            if (!response) return refuseTurnData();
            answered = true;
            // Retire before exposing the answer, including to iterator cleanup.
            call.close(true);
            yield { ...chunk, done: true, response };
            return;
          }
          yield chunk;
        }
        // A protected stream must not trigger a second, implicit completion.
        if (call.protected && !answered) return refuseTurnData();
      } finally {
        call.close(answered);
      }
    };
  }
  forwardTurnDataRoute(provider, inner);
  return forwardCheckpointRoute(provider, inner);
}

function invocation(inner: LLMProvider, request: LLMRequest, hooks?: LLMCallHooks) {
  const lease = openTurnDataWrapper(hooks, inner);
  const view = lease ? protectedView(request) : request;
  const bound = lease?.hooks ?? hooks;
  let active = true;
  let delegated = false;
  function enter(candidate: LLMRequest) {
    if (!active) return refuseTurnData();
    if (lease) {
      if (delegated || candidate !== view) return refuseTurnData();
      throwIfAborted(request.signal);
      if (checkedTurnDataRoute(bound, inner) !== lease.route) return refuseTurnData();
    }
    delegated = true;
    return lease ? request : candidate;
  }
  const next: ProviderNext = {
    async complete(candidate = view) {
      const actual = enter(candidate);
      // Each delegation owns the request it sends. Observing only the
      // wrapper input misattributes replaced content and collapses usage.
      const attempt = requestAttempt(bound, actual, inner.name);
      try {
        const response = await (lease?.route ?? inner).complete(actual, attempt.hooks);
        attempt.close('response', response);
        return response;
      } finally {
        attempt.close();
      }
    },
  };
  if (inner.stream) {
    next.stream = async function* (candidate = view) {
      // Check when iteration starts, not when the iterator was created.
      const actual = enter(candidate);
      const target = lease?.route ?? inner;
      if (!target.stream) return refuseTurnData();
      const attempt = requestAttempt(bound, actual, inner.name);
      try {
        const chunks = target.stream(actual, attempt.hooks);
        if (!attempt.observeChunk) {
          yield* chunks;
          return;
        }
        for await (const chunk of chunks) {
          attempt.observeChunk(chunk);
          yield chunk;
        }
      } catch (error) {
        attempt.close();
        throw error;
      } finally {
        attempt.close('no-response');
      }
    };
  }
  return {
    protected: !!lease,
    view,
    next,
    close(answered: boolean) {
      if (!active) return;
      active = false;
      lease?.close(answered && !delegated);
      if (!delegated) refuseObservedRequest(hooks);
    },
  };
}

function protectedView({ signal, ...request }: LLMRequest): LLMRequest {
  const copy = frozenCopyOf(request);
  if (!copy) return refuseTurnData();
  return Object.freeze({ ...copy, ...(signal && { signal }) });
}

// Read only port declarations, including class getters. Do not copy instance
// fields or bind model predicates to a different receiver.
function capabilities(inner: LLMProvider) {
  type Key = Exclude<keyof LLMProvider, 'name' | 'complete' | 'stream'>;
  const values: { [K in Key]-?: LLMProvider[K] } = {
    carriesInMessages: inner.carriesInMessages,
    carriesToolResultStatus: inner.carriesToolResultStatus,
    carriesParallelToolCalls: inner.carriesParallelToolCalls,
    carriesForcedToolChoice: inner.carriesForcedToolChoice,
    supportsForcedToolChoice: inner.supportsForcedToolChoice,
    carriesNativeOutputSchema: inner.carriesNativeOutputSchema,
    supportsNativeOutputSchema: inner.supportsNativeOutputSchema,
    supportsAutoNativeOutputSchema: inner.supportsAutoNativeOutputSchema,
    promptCaching: inner.promptCaching,
    thinkingHandler: inner.thinkingHandler,
    thinkingMode: inner.thinkingMode,
    thinkingBinding: inner.thinkingBinding,
  };
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
}
