import { copyJson } from '../../../lib/boundedJson.js';
import { throwIfAborted } from '../../../lib/abort.js';
import { catalogAttempt } from '../../../provider-contract/turnCatalog.js';
import { catalogPolicyDecision } from '../../../provider-contract/catalogCompletionPolicy.js';
import type { LLMCallHooks, LLMProvider, LLMRequest } from '../../../provider-contract/types.js';
import { sendUnder } from './client.js';
import type { BedrockClient, BedrockConverseCommand } from './types.js';

/** Native SDK v3 exposes send as a data method on the instance or its prototype. */
function catalogSdkSend(client: BedrockClient): BedrockClient['send'] | undefined {
  for (let owner: object | null = client; owner; owner = Object.getPrototypeOf(owner)) {
    const method = Object.getOwnPropertyDescriptor(owner, 'send');
    if (method) return typeof method.value === 'function' ? method.value : undefined;
  }
  return undefined;
}

type CommandType = new (input: BedrockConverseCommand) => unknown;
export function enrollCatalogSdk(
  client: BedrockClient,
  commands: Record<'Converse' | 'ConverseStream', CommandType>,
) {
  return {
    send: catalogSdkSend(client),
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
  const sdkSend = sdk.send;
  if (!sdkSend || Command !== sdk[operation] || catalogSdkSend(client) !== sdkSend)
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
  if (catalogSdkSend(client) !== sdkSend) throw new Error('Turn catalog SDK recipient changed');
  // Finalize the frozen input before rechecking the grant. The constructor and
  // command or client inspection can execute SDK-supplied code.
  send.authorize();
  throwIfAborted(signal);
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
