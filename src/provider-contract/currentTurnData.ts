import { TURN_DATA_HEADER } from '../lib/saidByPerson.js';
import { refuseObservedRequest } from './requestObserver.js';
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

// Only native callable pairs and registered single-recipient paths can opt in.
// Merely copying public provider declarations is insufficient.
function qualify(provider: LLMProvider): Route | undefined {
  const complete = Object.getOwnPropertyDescriptor(provider, 'complete')?.value;
  const route = routes.get(complete);
  if (!route) return;
  const stream = Object.getOwnPropertyDescriptor(provider, 'stream');
  if (
    route.binding !== Object.getOwnPropertyDescriptor(provider, 'thinkingBinding')?.value ||
    (stream ? !('value' in stream) : 'stream' in provider) ||
    (stream?.value !== undefined && route.stream !== stream.value) ||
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

export function forwardTurnDataRoute(wrapper: LLMProvider, provider: LLMProvider): void {
  const inner = qualify(provider);
  if (!inner) return;
  const stream = provider.stream;
  routes.set(wrapper.complete, {
    ...inner,
    complete: wrapper.complete,
    stream: wrapper.stream,
    parent: () => qualify(provider) === inner && provider.stream === stream,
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
  check: () => void;
  authorize: () => void;
  local: () => void;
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
  const stream = provider.stream;
  const current = () => qualify(provider) === route && provider.stream === stream;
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
      if (selected !== provider || !current()) return refuseTurnData();
      const key = Object.freeze({});
      let outcome: 'sent' | 'local' | undefined;
      attempts.set(key, {
        recipient,
        model,
        asked,
        message,
        check() {
          if (
            !attempts.has(key) ||
            thinkingBindingOf(provider, asked).binding !== 'unbound' ||
            recipient(asked) !== model ||
            !current()
          )
            return refuseTurnData();
        },
        authorize() {
          this.check();
          if (frame(run.read) !== content) return refuseTurnData();
          // Recheck after the host reader, which can itself change the route.
          this.check();
          outcome = 'sent';
        },
        local() {
          this.check();
          outcome ??= 'local';
        },
      });
      const bound: TicketHooks = { ...hooks, [ticket]: key };
      return {
        hooks: bound,
        transport: {
          name: provider.name,
          complete: route.complete,
          ...(stream && { stream: route.stream }),
        },
        verify() {
          if (!outcome) refuseTurnData();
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
  return {
    message: entry.message,
    authorize() {
      try {
        entry.authorize();
      } catch (error) {
        // This check runs before fetch, even when a preceding attempt was sent.
        refuseObservedRequest(hooks);
        throw error;
      }
    },
  };
}

// Return the exact callable pair, so a later property read cannot switch transports.
export function checkedTurnDataRoute(hooks: LLMCallHooks | undefined, provider: LLMProvider) {
  const key = (hooks as TicketHooks | undefined)?.[ticket];
  if (!key) return;
  const attempt = attempts.get(key);
  const route = qualify(provider);
  if (!attempt || route?.recipient !== attempt.recipient) return refuseTurnData();
  attempt.check();
  return route;
}

/** A wrapper never receives the hooks. Its delegation expires when it settles,
 * including calls still waiting for an asynchronous key or a retry delay. */
export function openTurnDataWrapper(hooks: LLMCallHooks | undefined, inner: LLMProvider) {
  const parent = (hooks as TicketHooks | undefined)?.[ticket];
  if (!parent) return;
  const entry = attempts.get(parent);
  if (!entry) return refuseTurnData();
  const key = Object.freeze({});
  const route = checkedTurnDataRoute(hooks, inner);
  if (!route) return refuseTurnData();
  attempts.set(key, {
    ...entry,
    check() {
      if (!attempts.has(key)) return refuseTurnData();
      entry.check();
    },
  });
  return {
    route,
    hooks: { ...hooks, [ticket]: key } as TicketHooks,
    close(local: boolean) {
      attempts.delete(key);
      if (local) entry.local();
    },
  };
}
