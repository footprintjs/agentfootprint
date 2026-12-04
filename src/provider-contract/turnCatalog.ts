import type { LLMCallHooks, LLMProvider } from './types.js';
import { forbidAutomaticReplay } from './replaySafety.js';

type Operation = 'Converse' | 'ConverseStream';
export interface CatalogAttempt {
  enter(
    model: string,
    operation: Operation,
  ): { text: string; authorize(): void; record(index: number): void; settled(): void };
}

interface CatalogRecipient {
  readonly leaf: LLMProvider;
  readonly model: (name: string) => string | undefined;
  readonly complete: LLMProvider['complete'];
  readonly stream: LLMProvider['stream'];
  readonly policyOwner?: LLMProvider;
  readonly current: () => boolean;
}

const qualified = new WeakMap<LLMProvider, CatalogRecipient>();
const binding = Symbol('agentfootprint.turnCatalog');
type BoundHooks = LLMCallHooks & { [binding]?: object };
const tickets = new WeakMap<object, { recipient: LLMProvider; attempt: CatalogAttempt }>();

function methodIsCurrent(
  provider: LLMProvider,
  key: 'complete' | 'stream',
  method: LLMProvider['complete'] | LLMProvider['stream'],
): () => boolean {
  const prototypes: object[] = [];
  let owner: object | null = provider;
  while (owner && !Object.hasOwn(owner, key)) {
    prototypes.push(owner);
    owner = Object.getPrototypeOf(owner);
  }
  return () => {
    for (const [index, current] of prototypes.entries()) {
      if (
        Object.hasOwn(current, key) ||
        Object.getPrototypeOf(current) !== (prototypes[index + 1] ?? owner)
      )
        return false;
    }
    if (!owner) return method === undefined;
    const property = Object.getOwnPropertyDescriptor(owner, key);
    return property !== undefined && 'value' in property && property.value === method;
  };
}

function recipientOf(provider: LLMProvider): CatalogRecipient | undefined {
  const recipient = qualified.get(provider);
  return recipient?.current() ? recipient : undefined;
}

export function registerCatalogLeaf(
  provider: LLMProvider,
  resolveModel: (model: string) => string | undefined,
  nativeLeaf: LLMProvider = provider,
  policyOwner?: LLMProvider,
): void {
  const complete = provider.complete;
  const stream = provider.stream;
  const completeIsCurrent = methodIsCurrent(provider, 'complete', complete);
  const streamIsCurrent = methodIsCurrent(provider, 'stream', stream);
  qualified.set(provider, {
    leaf: nativeLeaf,
    model: resolveModel,
    complete,
    stream,
    policyOwner,
    current: () => completeIsCurrent() && streamIsCurrent(),
  });
}

/** Library-owned wrappers retain one native recipient and one completion policy. */
export function registerCatalogResilience(
  wrapper: LLMProvider,
  primary: LLMProvider,
  fallback?: LLMProvider,
): void {
  const first = recipientOf(primary);
  const other = fallback && recipientOf(fallback);
  if (
    !first ||
    (fallback && (!other || other.leaf !== first.leaf || other.policyOwner !== first.policyOwner))
  )
    return;
  registerCatalogLeaf(
    wrapper,
    (model) => {
      const admitted = catalogLeafModel(primary, model);
      return admitted !== undefined &&
        (fallback === undefined || catalogLeafModel(fallback, model) === admitted)
        ? admitted
        : undefined;
    },
    first.leaf,
    first.policyOwner,
  );
}

export function catalogLeafModel(provider: LLMProvider, model: string): string | undefined {
  return recipientOf(provider)?.model(model);
}

export function catalogPolicyOwner(provider: LLMProvider): LLMProvider | undefined {
  return recipientOf(provider)?.policyOwner;
}

export function assertCatalogProvider(
  provider: LLMProvider,
  model: string | undefined,
  cacheOverride: boolean,
  choices?: readonly { provider: LLMProvider }[],
): string | undefined {
  const recipient = recipientOf(provider);
  const admitted = model === undefined ? undefined : recipient?.model(model);
  if (
    !recipient ||
    (model !== undefined && admitted === undefined) ||
    cacheOverride ||
    choices?.some((choice) => choice.provider !== provider)
  )
    throw new Error('Turn resource catalog requires a qualified provider and cache strategy');
  return admitted;
}

// A chart mounted as a tool can deliver the error message to its caller's model.
function changedCatalogProvider(): Error {
  return forbidAutomaticReplay(
    new Error('The catalog request stopped because its provider binding changed.', {
      cause: new Error('Turn resource catalog callable changed'),
    }),
  );
}

function transportFor(recipient: LLMProvider, check: (model: string) => void): LLMProvider {
  const methods = recipientOf(recipient);
  if (!methods) throw changedCatalogProvider();
  const stream = methods.stream;
  return {
    name: recipient.name,
    complete(request, hooks) {
      check(request.model);
      return Reflect.apply(methods.complete, recipient, [request, hooks]);
    },
    ...(stream && {
      stream(request, hooks) {
        check(request.model);
        return Reflect.apply(stream, recipient, [request, hooks]);
      },
    }),
  };
}

function checkRecipient(recipient: LLMProvider, member: LLMProvider, model: string): void {
  const root = recipientOf(recipient);
  const child = recipientOf(member);
  const resolved = root?.model(model);
  if (
    !root ||
    !child ||
    child.leaf !== root.leaf ||
    resolved === undefined ||
    child.model(model) !== resolved
  )
    throw changedCatalogProvider();
}

export function catalogHooks(hooks: LLMCallHooks, recipient: LLMProvider, attempt: CatalogAttempt) {
  const ticket = Object.freeze({});
  const transport = transportFor(recipient, (model) => checkRecipient(recipient, recipient, model));
  tickets.set(ticket, { recipient, attempt });
  return {
    transport,
    hooks: { ...hooks, [binding]: ticket } as BoundHooks,
    close() {
      tickets.delete(ticket);
    },
  };
}

export function hasCatalogAttempt(hooks: LLMCallHooks | undefined): boolean {
  return (hooks as BoundHooks | undefined)?.[binding] !== undefined;
}

/** Call only the captured library receiver after attempt callbacks have finished. */
export function catalogAttemptProvider(
  hooks: LLMCallHooks | undefined,
  provider: LLMProvider,
): LLMProvider | undefined {
  const ticket = (hooks as BoundHooks | undefined)?.[binding];
  if (!ticket) return;
  const entry = tickets.get(ticket);
  if (!entry) throw changedCatalogProvider();
  return transportFor(provider, (model) => checkRecipient(entry.recipient, provider, model));
}

export function catalogAttempt(
  hooks: LLMCallHooks | undefined,
  native: LLMProvider,
): CatalogAttempt | undefined {
  const ticket = (hooks as BoundHooks | undefined)?.[binding];
  if (!ticket) return;
  const entry = tickets.get(ticket);
  if (!entry || recipientOf(entry.recipient)?.leaf !== native) throw changedCatalogProvider();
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
      const send = authorizeCatalog(() => entry.attempt.enter(model, operation));
      return {
        ...send,
        authorize() {
          authorizeCatalog(send.authorize);
          check();
        },
      };
    },
  };
}

function authorizeCatalog<T>(authorize: () => T): T {
  try {
    return authorize();
  } catch (cause) {
    throw forbidAutomaticReplay(new Error('Turn resource catalog disclosure withheld', { cause }));
  }
}

export function catalogNativeLeaf(provider: LLMProvider): LLMProvider | undefined {
  return recipientOf(provider)?.leaf;
}
