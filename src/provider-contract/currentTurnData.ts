import { TURN_DATA_HEADER } from '../lib/saidByPerson.js';
import { forbidAutomaticReplay } from './replaySafety.js';
import type { LLMProvider, LLMCallHooks } from './types.js';
import { thinkingBindingOf } from './thinkingBinding.js';

type Source = { readonly source: string; readonly revision: string; readonly text: string };
type Resolve = (asked: string) => string;
type Binding = NonNullable<LLMProvider['thinkingBinding']>;
type Check = () => Source | undefined;

/** Invocation-only lease. Only an availability bit can cross a native pause. */
export interface TurnDataRun {
  readonly read: Check;
  pinned?: { recipient: Resolve; model: string; asked: string; content: string };
}

type Route = {
  recipient: Resolve;
  complete: LLMProvider['complete'];
  stream: LLMProvider['stream'];
  binding: Binding;
  parent?: () => boolean;
};
const routes = new WeakMap<LLMProvider['complete'], Route>();

// Only native callable pairs and single-recipient retry adapters can opt in.
// Merely copying public provider declarations is insufficient.
function qualify(provider: LLMProvider): Route | undefined {
  const route = routes.get(provider.complete);
  if (
    !route ||
    route.binding !== provider.thinkingBinding ||
    (provider.stream !== undefined && route.stream !== provider.stream) ||
    route.parent?.() === false
  )
    return;
  return route;
}

export function registerTurnDataGateway(provider: LLMProvider, recipient: Resolve): void {
  if (provider.thinkingBinding)
    routes.set(provider.complete, {
      recipient,
      complete: provider.complete,
      stream: provider.stream,
      binding: provider.thinkingBinding,
    });
}

export function forwardTurnDataRetry(retry: LLMProvider, provider: LLMProvider): void {
  // Do not sample a host's transport accessor while constructing an ordinary retry provider.
  const leaf = Object.getOwnPropertyDescriptor(provider, 'complete');
  if (!leaf || !('value' in leaf)) return;
  const inner = qualify(provider);
  if (!inner) return;
  routes.set(retry.complete, {
    ...inner,
    complete: retry.complete,
    stream: retry.stream,
    parent: () => qualify(provider) === inner,
  });
}

export function refuseTurnData(): never {
  throw forbidAutomaticReplay(
    Object.assign(new Error('Current turn data is unavailable for this request.'), {
      retryable: false,
    }),
  );
}

const identifier = /^[a-zA-Z0-9_.-]{1,64}$/;
function frame(read: Check): string {
  try {
    const data = read();
    if (!data) return refuseTurnData();
    const { source, revision, text } = data;
    if (
      typeof source !== 'string' ||
      !identifier.test(source) ||
      typeof revision !== 'string' ||
      !identifier.test(revision) ||
      typeof text !== 'string' ||
      !text.length ||
      text.length > 8192 ||
      new TextEncoder().encode(text).length > 8192
    )
      return refuseTurnData();
    return TURN_DATA_HEADER + JSON.stringify({ source, revision, text });
  } catch {
    // No host exception or value crosses the model-facing error boundary.
    return refuseTurnData();
  }
}

const ticket = Symbol('agentfootprint.currentTurnData');
type TicketHooks = LLMCallHooks & { [ticket]?: object };
type Attempt = {
  recipient: Resolve;
  model: string;
  asked: string;
  message: Readonly<{ role: 'user'; content: string }>;
  authorize: () => void;
};
const attempts = new WeakMap<object, Attempt>();

export function carriesTurnData(hooks: LLMCallHooks | undefined): boolean {
  return (hooks as TicketHooks | undefined)?.[ticket] !== undefined;
}

/** A new ticket is valid for one provider call, including that call's retry attempts. */
export function prepareTurnData(
  run: TurnDataRun | undefined,
  provider: LLMProvider,
  asked: string,
) {
  const route = qualify(provider);
  const recipient = route?.recipient;
  if (!run || !route || !recipient || thinkingBindingOf(provider, asked).binding !== 'unbound')
    return refuseTurnData();
  const model = recipient(asked);
  const pinned = run.pinned;
  if (
    pinned &&
    (pinned.recipient !== recipient || pinned.model !== model || pinned.asked !== asked)
  )
    return refuseTurnData();
  const content = frame(run.read);
  if (pinned && pinned.content !== content) return refuseTurnData();
  run.pinned ??= { recipient, model, asked, content };
  const message = Object.freeze({ role: 'user' as const, content });
  return {
    reason: 'current-turn-data',
    message,
    open(
      selected: LLMProvider,
      hooks: LLMCallHooks,
    ): { hooks: LLMCallHooks; transport: LLMProvider; verify(): void; close(): void } {
      if (selected !== provider || qualify(provider) !== route) return refuseTurnData();
      const key = Object.freeze({});
      let authorized = false;
      attempts.set(key, {
        recipient,
        model,
        asked,
        message,
        authorize() {
          if (
            !attempts.has(key) ||
            qualify(provider) !== route ||
            recipient(asked) !== model ||
            thinkingBindingOf(provider, asked).binding !== 'unbound' ||
            frame(run.read) !== content
          )
            return refuseTurnData();
          authorized = true;
        },
      });
      const bound: TicketHooks = { ...hooks, [ticket]: key };
      return {
        hooks: bound,
        transport: {
          name: provider.name,
          complete: route.complete,
          ...(provider.stream && { stream: route.stream }),
        },
        verify() {
          if (!authorized) refuseTurnData();
        },
        close() {
          attempts.delete(key);
        },
      };
    },
  };
}

/** Only this native gateway may read the frame. A retired ticket fails closed. */
export function gatewayTurnData(
  hooks: LLMCallHooks | undefined,
  recipient: Resolve,
  asked: string,
  model: string,
) {
  const key = (hooks as TicketHooks | undefined)?.[ticket];
  if (!key) return;
  const entry = attempts.get(key);
  if (!entry || entry.recipient !== recipient || entry.asked !== asked || entry.model !== model)
    return refuseTurnData();
  return entry;
}

/** Check the inner transport again after a retry delay, before entering a fresh attempt. */
export function checkTurnDataRetry(hooks: LLMCallHooks | undefined, provider: LLMProvider): void {
  const key = (hooks as TicketHooks | undefined)?.[ticket];
  if (!key) return;
  const attempt = attempts.get(key);
  if (!attempt || qualify(provider)?.recipient !== attempt.recipient) refuseTurnData();
}
