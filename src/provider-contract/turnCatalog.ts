import type { LLMCallHooks, LLMProvider } from './types.js';

type Operation = 'Converse' | 'ConverseStream';
export interface CatalogAttempt {
  enter(
    model: string,
    operation: Operation,
  ): { text: string; authorize(): void; record(index: number): void; settled(): void };
}
const qualified = new WeakMap<
  LLMProvider,
  {
    leaf: LLMProvider;
    model(name: string): string | undefined;
    complete: LLMProvider['complete'];
    stream: LLMProvider['stream'];
  }
>();
const binding = Symbol('agentfootprint.turnCatalog');
type BoundHooks = LLMCallHooks & { [binding]?: object };
const tickets = new WeakMap<object, { recipient: LLMProvider; attempt: CatalogAttempt }>();

export function registerCatalogLeaf(
  provider: LLMProvider,
  resolveModel: (model: string) => string | undefined,
  nativeLeaf: LLMProvider = provider,
): void {
  qualified.set(provider, {
    leaf: nativeLeaf,
    model: resolveModel,
    complete: provider.complete,
    stream: provider.stream,
  });
}

export function catalogLeafModel(provider: LLMProvider, model: string): string | undefined {
  const leaf = qualified.get(provider);
  return leaf && leaf.complete === provider.complete && leaf.stream === provider.stream
    ? leaf.model(model)
    : undefined;
}

// A chart mounted as a tool can deliver the error message to its caller's model.
// The direct host can follow the cause to the provider method check.
function changedCatalogProvider(): Error {
  return new Error('The catalog request stopped because its provider binding changed.', {
    cause: new Error('Turn resource catalog callable changed'),
  });
}

export function catalogHooks(hooks: LLMCallHooks, recipient: LLMProvider, attempt: CatalogAttempt) {
  const ticket = Object.freeze({});
  const methods = qualified.get(recipient);
  if (!methods) throw new Error('Turn resource catalog recipient changed');
  const check = () => {
    if (methods.complete !== recipient.complete || methods.stream !== recipient.stream)
      throw changedCatalogProvider();
  };
  const stream = methods.stream;
  const transport: LLMProvider = {
    name: recipient.name,
    complete(request, hooks) {
      check();
      return methods.complete.call(recipient, request, hooks);
    },
    ...(stream && {
      stream(request, hooks) {
        check();
        return stream.call(recipient, request, hooks);
      },
    }),
  };
  tickets.set(ticket, { recipient, attempt });
  return {
    transport,
    hooks: { ...hooks, [binding]: ticket } as BoundHooks,
    close() {
      tickets.delete(ticket);
    },
  };
}

export function catalogAttempt(
  hooks: LLMCallHooks | undefined,
  native: LLMProvider,
): CatalogAttempt | undefined {
  const ticket = (hooks as BoundHooks | undefined)?.[binding];
  if (!ticket) return;
  const entry = tickets.get(ticket);
  if (!entry || qualified.get(entry.recipient)?.leaf !== native)
    throw new Error('Turn resource catalog recipient changed');
  return {
    enter(model, operation) {
      const check = () => {
        if (
          catalogLeafModel(entry.recipient, model) !== model ||
          catalogLeafModel(native, model) !== model
        )
          throw changedCatalogProvider();
      };
      check();
      const send = entry.attempt.enter(model, operation);
      return {
        ...send,
        authorize() {
          send.authorize();
          check();
        },
      };
    },
  };
}

export function catalogNativeLeaf(provider: LLMProvider): LLMProvider | undefined {
  return qualified.get(provider)?.leaf;
}
