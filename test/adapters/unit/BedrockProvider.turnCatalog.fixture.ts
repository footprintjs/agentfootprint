import { vi } from 'vitest';
import {
  Agent,
  type TurnCatalogAddress,
  type TurnCatalogContext,
  type TurnResourceCatalog,
  type TurnCatalogSnapshot,
} from '../../../src/index.js';
import { bedrock } from '../../../src/adapters/llm/BedrockProvider.js';
import type {
  BedrockClient,
  BedrockConverseCommand,
} from '../../../src/adapters/llm/BedrockProvider/types.js';
export const model = 'anthropic.claude-sonnet-4-5-20250929-v1:0';
export const identity = { tenant: 't', principal: 'owner', conversationId: 'dashboard' };
export function fixture(
  afterStream?: () => void,
  reply = 'done',
  propose = false,
  construct?: (input: BedrockConverseCommand) => void,
  script: ('tool' | 'error' | 'done')[] = [],
) {
  class Converse {
    constructor(readonly input: BedrockConverseCommand) {
      construct?.(input);
    }
  }
  class ConverseStream {
    constructor(readonly input: BedrockConverseCommand) {
      construct?.(input);
    }
  }
  let active = true;
  let visible = 'East';
  const directory = new Map<string, TurnCatalogSnapshot & { origin: TurnCatalogContext }>();
  let completions = 0;
  const legs = new Map<string, string>();
  const owns = (address: TurnCatalogAddress, legId: string) =>
    legs.get(legId) === JSON.stringify(address);
  const port = {
    capture: vi.fn(async (ctx) => {
      const ref = 'snapshot-' + ctx.runId;
      const value = {
        ref,
        origin: ctx,
        generation: '1',
        asOf: ctx.startedAt,
        status: 'complete' as const,
        rows: [{ kind: 'dashboard', ref: visible }],
      };
      directory.set(ref, value);
      return value;
    }),
    reopen: vi.fn(async (key) => directory.get(key.ref)),
    continuations: {
      owns,
      bind(address, previousId, nextId) {
        const original = directory.get(address.ref);
        if (
          !original ||
          original.origin.runId !== address.runId ||
          (previousId !== address.runId && !owns(address, previousId)) ||
          (legs.has(nextId) && !owns(address, nextId))
        )
          return false;
        legs.set(nextId, JSON.stringify(address));
        return true;
      },
    },
    canRecover: () => active,
    canServe: () => active,
    canRead: (_address, reader) => active && reader.tenant === 't',
  } satisfies TurnResourceCatalog;
  const commands: { name: string; body: BedrockConverseCommand }[] = [];
  const sdkSignals: (AbortSignal | undefined)[] = [];
  const client: BedrockClient = {
    async send(command, options) {
      sdkSignals.push(options?.abortSignal);
      const request = command as Converse;
      commands.push({ name: request.constructor.name, body: structuredClone(request.input) });
      if (request instanceof ConverseStream) {
        afterStream?.();
        return {};
      }
      const step = script[completions++];
      if (step === 'error') throw new Error('scripted interruption');
      if (
        step === 'tool' ||
        (propose && !request.input.messages.some((m) => m.content.some((b) => 'toolResult' in b)))
      )
        return {
          output: {
            message: {
              content: [{ toolUse: { toolUseId: 'c' + completions, name: 'inspect', input: {} } }],
            },
          },
          stopReason: 'tool_use',
        };
      return {
        output: { message: { content: [{ text: reply }] } },
        stopReason: 'end_turn',
        usage: { inputTokens: 15, outputTokens: 2 },
      };
    },
  };
  const provider = bedrock({ _commands: { Converse, ConverseStream }, _client: client });
  const agent = (armed = true) =>
    Agent.create({ provider, model, ...(armed && { turnResourceCatalog: port }) })
      .system('Read the dashboard')
      .build();
  return {
    agent,
    client,
    provider,
    port,
    commands,
    sdkSignals,
    change: (next: string) => {
      visible = next;
    },
    revoke: () => {
      active = false;
    },
  };
}
