import { copyJson } from '../../../lib/boundedJson.js';
import { throwIfAborted } from '../../../lib/abort.js';
import { lazyRequire } from '../../../lib/lazyRequire.js';
import { catalogAttempt } from '../../../provider-contract/turnCatalog.js';
import { catalogPolicyDecision } from '../../../provider-contract/catalogCompletionPolicy.js';
import type { LLMCallHooks, LLMProvider, LLMRequest } from '../../../provider-contract/types.js';
import { sendUnder } from './client.js';
import type { BedrockClient, BedrockConverseCommand } from './types.js';

type ProxyCheck = (value: unknown) => boolean;

/** Keep the optional native adapter's built-in lookup off the static import graph. */
function sdkProxyCheck(): ProxyCheck | undefined {
  try {
    return lazyRequire<typeof import('node:util')>('node:util').types.isProxy;
  } catch {
    return undefined;
  }
}

/** The final lookup must not run injected code between authorization and invocation. */
function catalogSdkSend(
  client: BedrockClient,
  isProxy: ProxyCheck,
): BedrockClient['send'] | undefined {
  for (let owner: object | null = client; owner; owner = Object.getPrototypeOf(owner)) {
    if (isProxy(owner)) return undefined;
    const method = Object.getOwnPropertyDescriptor(owner, 'send');
    if (method) {
      const value: unknown = Object.hasOwn(method, 'value') ? method.value : undefined;
      if (typeof value === 'function' && !isProxy(value)) return value as BedrockClient['send'];
      return undefined;
    }
  }
  return undefined;
}

type CommandType = new (input: BedrockConverseCommand) => unknown;
export function enrollCatalogSdk(
  client: BedrockClient,
  commands: Record<'Converse' | 'ConverseStream', CommandType>,
) {
  const isProxy = sdkProxyCheck();
  return {
    isProxy,
    send: isProxy && catalogSdkSend(client, isProxy),
    Converse: commands.Converse,
    ConverseStream: commands.ConverseStream,
  };
}

/** The SDK invocation is the last owned boundary on this native adapter. */
export function sendCatalogCommand(
  native: LLMProvider,
  hooks: LLMCallHooks | undefined,
  operation: 'Converse' | 'ConverseStream',
  client: BedrockClient,
  sdk: ReturnType<typeof enrollCatalogSdk>,
  Command: new (input: BedrockConverseCommand) => unknown,
  input: BedrockConverseCommand,
  request: LLMRequest,
): Promise<unknown> {
  const signal = request.signal;
  const attempt = catalogAttempt(hooks, native);
  if (!attempt) return sendUnder(client, new Command(input), signal);
  const { isProxy, send: sdkSend } = sdk;
  if (
    !isProxy ||
    !sdkSend ||
    Command !== sdk[operation] ||
    catalogSdkSend(client, isProxy) !== sdkSend
  )
    throw new Error('Turn catalog SDK recipient changed');
  const send = attempt.enter(input.modelId, operation);
  const index = input.messages.length;
  input.messages.push({ role: 'user', content: [{ text: send.text }] });
  const expected = copyJson(input, Infinity, true) as BedrockConverseCommand;
  const command = new Command(input) as { input?: BedrockConverseCommand };
  throwIfAborted(signal);
  const policy = catalogPolicyDecision(hooks);
  if (policy) {
    const logical = {
      ...request,
      messages: [...request.messages, { role: 'user', content: send.text }],
      signal: undefined,
    };
    if (new TextEncoder().encode(JSON.stringify(logical)).byteLength > policy.maxRequestBytes)
      throw new Error('Turn catalog completion exceeds the request byte limit');
    throwIfAborted(policy.signal);
  }
  // Host authorization can call back into the application. Inspect the constructed command
  // after it returns, then hand the captured method the same detached, immutable bytes.
  send.authorize();
  throwIfAborted(signal);
  const descriptor = Object.getOwnPropertyDescriptor(command, 'input');
  if (!descriptor || descriptor.value !== input)
    throw new Error('Cannot verify the catalog placement in this command');
  const checked = copyJson(input, Infinity, true) as BedrockConverseCommand;
  const actual = checked.messages;
  const entry = actual?.[index];
  const block = entry?.content[0];
  if (
    actual?.length !== index + 1 ||
    entry?.role !== 'user' ||
    entry.content.length !== 1 ||
    !block ||
    !('text' in block) ||
    block.text !== send.text
  )
    throw new Error('Cannot verify the catalog placement in this command');
  if (policy) {
    if (
      policy.reminder &&
      (checked.system?.some((part) => 'cachePoint' in part) ||
        checked.toolConfig?.tools.some((part) => 'cachePoint' in part) ||
        checked.messages.some((message) => message.content.some((part) => 'cachePoint' in part)))
    )
      throw new Error('Turn catalog reminder requires a command without cache points');
  }
  if (JSON.stringify(checked) !== JSON.stringify(expected))
    throw new Error('Turn catalog command changed after preparation');
  Object.defineProperty(command, 'input', { value: checked, writable: false, configurable: false });
  // Finalize the input before asking the host for its grant. That callback can
  // change the client, so check the data method again without running its traps.
  send.authorize();
  throwIfAborted(signal);
  if (catalogSdkSend(client, isProxy) !== sdkSend)
    throw new Error('Turn catalog SDK recipient changed');
  let submitted: Promise<unknown>;
  try {
    submitted = Reflect.apply(
      sdkSend,
      client,
      signal ? [command, { abortSignal: signal }] : [command],
    );
  } finally {
    send.record(index);
  }
  return submitted.then((response) => {
    send.settled();
    return response;
  });
}
