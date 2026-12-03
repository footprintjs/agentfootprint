import type { TypedScope } from 'footprintjs';
import { callUnder } from '../../../lib/abort.js';
import { RECEIPT_KEY } from '../../../lib/conventions.js';
import { typedEmit } from '../../../recorders/core/typedEmit.js';
import { recordModelContext } from '../../../recorders/core/recordModelContext.js';
import { resilienceHooks } from '../../../recorders/core/resilienceHooks.js';
import type { InjectionRecord } from '../../../recorders/core/types.js';
import type { LLMRequest } from '../../../provider-contract/types.js';
import { captureProviderResponse } from '../../../provider-contract/responseAdmission.js';
import { buildReceipt, receiptPieces } from '../../agent/receipt/receipt.js';
import { emitCostTick } from '../../cost.js';
import {
  joinSystemPrompt,
  messagesFromInjections,
  stripFrameworkFields,
} from '../../agent/composeRequest.js';
import { admitProviderIntervention, admitInterventionError } from '../../providerIntervention.js';
import type { LLMCallState } from '../types.js';
import type { CallChartOptions } from './options.js';

export function createCallModel(options: CallChartOptions) {
  const {
    provider,
    model,
    temperature,
    maxTokens,
    pricingTable,
    costBudget,
    recordReceiptValue: recordReceipt,
    recordSystemPromptValue: recordSystemPrompt,
  } = options;
  const callLLM = async (scope: TypedScope<LLMCallState>) => {
    const systemPromptInjections = (scope.systemPromptInjections ??
      []) as readonly InjectionRecord[];
    const messagesInjections = (scope.messagesInjections ?? []) as readonly InjectionRecord[];
    const iteration = (scope.iteration as number | undefined) ?? 1;

    const systemPrompt = joinSystemPrompt(systemPromptInjections);

    // The messages-slot join (9.88.0). One exported rule, for the same
    // reason the system-prompt join is one: `LLMCall` has no `history`, so
    // these records ARE the committed conversation, and `servedAt` rebuilds
    // it by calling this identical function over the identical records.
    //
    // The framework-field strip rides with it (9.91.0) — the third rule of
    // the one assembly. It is identity on what this slot composes today, and
    // it is here so the two sides cannot drift the day that changes: the
    // rebuild applies it, so the mint applies it.
    const messages = stripFrameworkFields(messagesFromInjections(messagesInjections));

    typedEmit(scope, 'agentfootprint.stream.llm_start', {
      iteration,
      provider: provider.name,
      model,
      systemPromptChars: systemPrompt.length,
      // Opt-in (9.50.0): the assembled prompt VERBATIM, exactly the string
      // handed to the provider below.
      ...(recordSystemPrompt && { systemPromptText: systemPrompt }),
      messagesCount: messages.length,
      toolsCount: 0,
      ...(temperature !== undefined && { temperature }),
    });

    const startMs = Date.now();
    // ONE request object, built once and both sent and fingerprinted —
    // never assembled twice (9.91.0). A second literal at the mint would be
    // a second assembly, and the whole point of a receipt is that it
    // describes THIS one.
    const request: LLMRequest = {
      systemPrompt: systemPrompt.length > 0 ? systemPrompt : undefined,
      messages,
      model,
      ...(temperature !== undefined && { temperature }),
      ...(maxTokens !== undefined && { maxTokens }),
    };

    recordModelContext(scope, () => ({
      iteration,
      systemPieces: systemPromptInjections,
      tools: [],
    }));

    // ── THE RECEIPT (9.91.0) ─────────────────────────────────────────
    // Written immediately before the provider is called, so it is committed
    // in the call-llm bundle that already exists — and before rather than
    // after on purpose: the stage commits on the error path too, so a call
    // that throws still leaves the record of what it was about to send.
    //
    // The mint is `receipt.ts` · `buildReceipt`, the same one the agent's
    // `call-llm` calls, salted with this run's own id. There is no cache
    // strategy on this chart, so the request handed out is the request
    // assembled: `baseRequest` and `preparedRequest` are the same object and
    // `cache.transform` records `'unchanged'` — exactly what an agent
    // running a pass-through strategy records, and true for the same reason.
    // `cache.strategy: null` is the half `transform` cannot say (9.93.0):
    // nothing stood between assembly and the port, so the served view
    // raises no `cache-transform` gap on this chart.
    //
    // NOT HERE: `omittedForAttention`. This chart has no window, so nothing
    // is ever dropped before a call, and the absent key says exactly that.
    if (recordReceipt) {
      scope[RECEIPT_KEY] = buildReceipt({
        runId: options.runIdOf(scope),
        epoch: iteration,
        model,
        provider: provider.name,
        systemText: systemPrompt,
        systemPieces: receiptPieces(systemPromptInjections),
        messages,
        requestOnly: [],
        tools: [],
        forced: null,
        withheld: null,
        baseRequest: request,
        preparedRequest: request,
        strategy: null,
      });
    }

    // Raw provider errors propagate untouched (reliability + merge
    // layers classify on the raw message). The friendly translation
    // for non-developers happens once at the terminal boundary —
    // ErrorBridge humanizes the `error.fatal` event the monitor reads.
    //
    // The run's signal (its deadline included) rides the request and bounds
    // the wait, and an answer that lands after it is refused before
    // `llm_end` or the cost tick could count it (lib/abort.ts · callUnder).
    const response = captureProviderResponse(
      await callUnder(request, scope.$getEnv?.()?.signal, (wired) =>
        provider.complete(
          wired,
          // Resilience-report channel: a decorated provider's fallback /
          // retry / recovery becomes an in-run typed event here.
          resilienceHooks(scope, recordReceipt),
        ),
      ).catch((error: unknown) => admitInterventionError(scope, error)),
    );
    if (
      admitProviderIntervention(scope, response, () => {
        typedEmit(scope, 'agentfootprint.stream.llm_end', {
          iteration,
          content: '',
          contentWithheld: true,
          toolCallCount: 0,
          usage: response.usage,
          stopReason: response.stopReason,
          durationMs: Date.now() - startMs,
        });
        emitCostTick(
          scope,
          pricingTable,
          costBudget,
          { provider: provider.name, model },
          response.usage,
        );
      })
    )
      return;
    const durationMs = Date.now() - startMs;

    typedEmit(scope, 'agentfootprint.stream.llm_end', {
      iteration,
      content: response.content,
      toolCallCount: response.toolCalls.length,
      usage: response.usage,
      stopReason: response.stopReason,
      durationMs,
    });

    emitCostTick(
      scope,
      pricingTable,
      costBudget,
      { provider: provider.name, model },
      response.usage,
    );

    // Write outputs to scope so downstream stages (sf-thinking,
    // extract-final) can read them. The chart's TraversalResult
    // bubbles up via scope.answer + outputMapper, NOT via this
    // stage's return value (which is intentionally undefined now).
    scope.answer = response.content;
    if (response.rawThinking !== undefined) {
      scope.rawThinking = response.rawThinking;
    }
    return undefined;
  };

  return callLLM;
}
