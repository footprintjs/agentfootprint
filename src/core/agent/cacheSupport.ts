/** Build-time cache diagnostic. Never evaluates a policy predicate, reads
 * prompt text, or serializes a provider/options bag. The Agent calls once
 * at construction; the returned policy source becomes fixed run metadata.
 */
import { isDevMode } from 'footprintjs';
import type { CachePolicy, CacheStrategy } from '../../cache/types.js';
import type { AgentRunConfiguredPayload } from '../../events/payloads.js';
import type { Injection } from '../../injection-engine/types.js';

export function cacheRequestedWithoutSupport(args: {
  readonly strategy: CacheStrategy;
  readonly providerName: string;
  readonly systemPrompt: string;
  readonly systemPolicy: CachePolicy;
  readonly systemExplicit: boolean;
  readonly unavailableFor: NonNullable<
    NonNullable<AgentRunConfiguredPayload['cache']>['unavailableFor']
  >;
  readonly injections: readonly Injection[];
  readonly disabled: boolean;
}): AgentRunConfiguredPayload['cache'] {
  if (args.disabled || args.strategy.name !== 'none') return undefined;
  let requested: 'explicit' | 'default' | undefined =
    args.systemPrompt.length > 0 && args.systemPolicy !== 'never'
      ? args.systemExplicit
        ? 'explicit'
        : 'default'
      : undefined;
  for (const injection of args.injections) {
    if (
      !(
        injection.inject.systemPrompt?.length ||
        injection.inject.messages?.length ||
        injection.inject.tools?.length
      )
    )
      continue;
    if (injection.metadata?.cache === undefined || injection.metadata.cache === 'never') continue;
    // Named factories record the source before applying their defaults. A
    // custom Injection that authors metadata.cache itself is explicit.
    const source = injection.metadata.cachePolicySource === 'default' ? 'default' : 'explicit';
    if (source === 'explicit' || requested === undefined) requested = source;
  }
  if (requested === undefined) return undefined;
  const unavailableFor = args.unavailableFor;
  if (isDevMode() && (requested === 'explicit' || unavailableFor === 'model')) {
    const policy =
      requested === 'explicit' ? 'caching was requested' : 'the default cache policy applies';
    const selection = {
      model: `provider '${args.providerName}' declares no caching for the configured model`,
      provider: `provider '${args.providerName}' is configured with cache strategy 'none'`,
      override: "the host cache strategy override selects 'none'",
    };
    const advice =
      unavailableFor === 'override'
        ? 'Choose a different host strategy, or disable caching.'
        : 'Choose a supported provider/model, or disable caching.';
    // eslint-disable-next-line no-console
    console.warn(
      `agentfootprint Agent: ${policy}, but ${selection[unavailableFor]}. No cache markers will be sent. ${advice}`,
    );
  }
  return { requested, strategy: 'none', status: 'not-applicable', unavailableFor };
}
