import { eitherSignal, throwIfAborted, untilAborted } from '../lib/abort.js';
import { forbidAutomaticReplay } from './replaySafety.js';
import type { LLMCallHooks, LLMProvider, LLMRequest, LLMResponse } from './types.js';
import {
  catalogLeafModel,
  catalogNativeLeaf,
  catalogPolicyOwner,
  registerCatalogLeaf,
} from './turnCatalog.js';

/** Host-owned constraints for one enrolled completion. All byte counts are UTF-8 JSON. */
export interface TurnCatalogCompletionPolicy {
  prepare(summary: {
    readonly model: string;
    readonly iteration: number;
    readonly messageCount: number;
  }): {
    readonly reminder?: string;
    readonly maxRequestBytes: number;
    readonly signal?: AbortSignal;
  };
  afterComplete?(response: Pick<LLMResponse, 'content' | 'toolCalls'>): void | Promise<void>;
}

export type CatalogLimits = ReturnType<TurnCatalogCompletionPolicy['prepare']>;
const policies = new WeakMap<LLMProvider, TurnCatalogCompletionPolicy>();
const decisions = new WeakMap<object, CatalogLimits>();
const marker = Symbol('bounded catalog completion');
type Marked = LLMCallHooks & { [marker]?: object };

export function prepareCatalogPolicy(
  provider: LLMProvider,
  request: LLMRequest,
  iteration: number,
): CatalogLimits | undefined {
  const owner = catalogPolicyOwner(provider);
  const policy = owner && policies.get(owner);
  if (!policy) return;
  const { reminder, maxRequestBytes, signal } = policy.prepare({
    model: request.model,
    iteration,
    messageCount: request.messages.length,
  });
  if (
    !Number.isSafeInteger(maxRequestBytes) ||
    maxRequestBytes < 0 ||
    (reminder !== undefined && typeof reminder !== 'string')
  )
    throw new TypeError('Invalid catalog completion policy');
  throwIfAborted(signal);
  return Object.freeze({
    maxRequestBytes,
    ...(reminder && { reminder }),
    ...(signal && { signal }),
  });
}

export function markCatalogPolicy(hooks: LLMCallHooks, decision: CatalogLimits): LLMCallHooks {
  const token = Object.freeze({});
  decisions.set(token, decision);
  return { ...hooks, [marker]: token } as Marked;
}

export function catalogPolicyDecision(hooks?: LLMCallHooks): CatalogLimits | undefined {
  const token = (hooks as Marked | undefined)?.[marker];
  return token && decisions.get(token);
}

/** Enroll a complete-only host policy with one actual native Bedrock provider. */
export function withTurnCatalogCompletionPolicy(
  native: LLMProvider,
  policy: TurnCatalogCompletionPolicy,
): LLMProvider {
  if (catalogNativeLeaf(native) !== native)
    throw new TypeError('A registered native catalog provider is required');
  const complete = native.complete;
  const wrapper: LLMProvider = {
    ...native,
    stream: undefined,
    async complete(request, hooks) {
      const decision = catalogPolicyDecision(hooks);
      const check = () => {
        if (!catalogLeafModel(native, request.model))
          throw new Error('Turn catalog completion leaf changed');
      };
      check();
      if (!decision) throw new Error('Catalog completion policy requires an enrolled Agent turn');
      const signal = eitherSignal(decision.signal, request.signal);
      throwIfAborted(signal);
      const actual = signal ? { ...request, signal } : request;
      const observed = {
        ...structuredClone({ ...actual, signal: undefined }),
        ...(signal && { signal }),
      };
      hooks?.onReplayPrepared?.({
        provider: native.name,
        model: request.model,
        request: observed,
        omissions: [],
      });
      throwIfAborted(signal);
      check();
      const response = await Reflect.apply(complete, native, [actual, hooks]);
      throwIfAborted(signal);
      try {
        await untilAborted(
          policy.afterComplete?.({
            content: response.content,
            toolCalls: structuredClone(response.toolCalls),
          }),
          signal,
        );
        throwIfAborted(signal);
      } catch (cause) {
        throw forbidAutomaticReplay(
          new Error(
            'Catalog completion policy refused the response: ' +
              (cause instanceof Error ? cause.message : 'policy failure'),
            { cause },
          ),
        );
      }
      return response;
    },
  };
  registerCatalogLeaf(wrapper, (model) => catalogLeafModel(native, model), native, wrapper);
  policies.set(wrapper, policy);
  return Object.freeze(wrapper);
}
