/** Request and history wire translation, including existing cache placement. */
import type { LLMRequest, LLMToolSchema } from '../../../provider-contract/types.js';
import { UnsupportedThinkingError } from '../../../thinking/errors.js';
import type { CacheCommandReason } from '../../../provider-contract/requestObserver.js';
import { UnsupportedToolChoiceError } from '../../../provider-contract/forcedToolChoice.js';
import { checkpointMarkers } from '../../../provider-contract/checkpointRoute.js';
import { anthropicModelFamily, anthropicTakesForcedToolChoice } from '../anthropicModels.js';
import { applyCacheMarkers, type BedrockMessagePosition } from '../bedrockCacheWire.js';
import { bedrockModelArn } from '../bedrockModelArn.js';
import { bedrockCacheFacts, type BedrockCacheFacts } from '../bedrockModels.js';
import type {
  BedrockConverseCommand,
  BedrockContentBlock,
  BedrockMessage,
  BedrockTool,
} from './types.js';

export function buildInput(
  req: LLMRequest,
  model: string,
  defaultMaxTokens: number,
  cacheFacts: BedrockCacheFacts | undefined,
  defaultParallelToolCalls?: boolean,
  /** This instance's own model resolver, the recipient a named checkpoint was planned for. */
  checkpointRoute?: (asked: string) => string,
): {
  readonly input: BedrockConverseCommand;
  readonly cache: { reason: CacheCommandReason; points: number };
} {
  // Converse accepts provider-specific thinking parameters, but enabling one
  // without carrying its signed reasoning through response/tool-result replay
  // would still break the conversation. Refuse this adapter's unsupported
  // intent before constructing a command on either transport path.
  if (req.thinking) {
    throw new UnsupportedThinkingError({
      provider: 'bedrock',
      model,
      reason: 'no-thinking',
      detail:
        'this Converse adapter does not implement thinking response and signed replay, so ' +
        '.thinking() cannot be honoured. Drop .thinking(), or use invokeModelGateway for ' +
        'a supported Claude Messages route through your gateway.',
    });
  }
  if (
    req.toolChoice !== undefined &&
    (req.tools?.length ?? 0) > 0 &&
    !anthropicTakesForcedToolChoice(model)
  ) {
    throw new UnsupportedToolChoiceError({ provider: 'bedrock', model });
  }
  const parallelToolCalls = req.parallelToolCalls ?? defaultParallelToolCalls;
  const positions: (BedrockMessagePosition | undefined)[] = [];
  const input: BedrockConverseCommand = {
    modelId: model,
    messages: toBedrockMessages(req.messages, positions, supportsBedrockToolResultStatus(model)),
  };
  if (req.systemPrompt) input.system = [{ text: req.systemPrompt }];
  if (req.tools && req.tools.length > 0) {
    if (parallelToolCalls === false && bedrockClaudeFamily(model) === undefined) {
      throw new TypeError('bedrock: parallelToolCalls false requires a recognized Claude model.');
    }
    input.toolConfig = {
      tools: req.tools.map(toBedrockTool),
      // v7.26 — forced choice of one named tool. Nested inside the same guard
      // because `toolChoice` lives ON `toolConfig`: there is no place to put
      // it on a request that carries no tools.
      ...(req.toolChoice && { toolChoice: { tool: { name: req.toolChoice.name } } }),
    };
    if (parallelToolCalls === false) {
      // The typed Converse choice owns the mode. Send only the Claude extension here.
      input.toolConfig.toolChoice ??= { auto: {} };
      input.additionalModelRequestFields = { tool_choice: { disable_parallel_tool_use: true } };
    }
  }
  const inference: BedrockConverseCommand['inferenceConfig'] = {
    maxTokens: req.maxTokens ?? defaultMaxTokens,
  };
  if (req.temperature !== undefined) inference.temperature = req.temperature;
  if (req.stop && req.stop.length > 0) inference.stopSequences = [...req.stop];
  input.inferenceConfig = inference;
  // A named checkpoint was planned against the model the caller asked for. The
  // shorthand 'bedrock' resolves to another ID here, and the wire compares the
  // marker with the resolved one, so carry the planned resolution across.
  const markers = checkpointMarkers(req.cacheMarkers ?? [], req.model, checkpointRoute);
  const points = applyCacheMarkers(input, markers, cacheFacts, positions);
  const reason =
    cacheFacts === undefined
      ? 'route-unresolved'
      : markers.length === 0
      ? 'no-markers'
      : points === 0
      ? 'boundaries-rejected'
      : 'prepared';
  return { input, cache: { reason, points } };
}

function toBedrockMessages(
  messages: LLMRequest['messages'],
  positions: (BedrockMessagePosition | undefined)[],
  supportsToolResultStatus: boolean,
): BedrockMessage[] {
  const result: BedrockMessage[] = [];
  for (const [messageIndex, m] of messages.entries()) {
    if (m.role === 'system') continue; // system goes in `system` field
    if (m.role === 'user') {
      result.push({ role: 'user', content: [{ text: m.content }] });
      positions[messageIndex] = { message: result.length - 1, content: 0 };
      continue;
    }
    if (m.role === 'assistant') {
      const blocks: BedrockContentBlock[] = [];
      if (m.content) blocks.push({ text: m.content });
      if (m.toolCalls) {
        for (const tc of m.toolCalls) {
          blocks.push({
            toolUse: { toolUseId: tc.id, name: tc.name, input: { ...tc.args } },
          });
        }
      }
      // An assistant turn with no text and no tool calls carries nothing, and
      // Converse refuses a blank text block — drop it, the same rule the
      // Anthropic wire keeps (`anthropicMessagesWire.ts` · `toAnthropicMessages`).
      if (blocks.length === 0) continue;
      result.push({ role: 'assistant', content: blocks });
      positions[messageIndex] = { message: result.length - 1, content: blocks.length - 1 };
      continue;
    }
    if (m.role === 'tool') {
      const block: BedrockContentBlock = {
        toolResult: {
          toolUseId: m.toolCallId ?? '',
          content: [{ text: m.content }],
          ...(supportsToolResultStatus && m.toolResultStatus === 'error' && { status: 'error' }),
        },
      };
      const last = result[result.length - 1];
      if (last && last.role === 'user') {
        last.content.push(block);
      } else {
        result.push({ role: 'user', content: [block] });
      }
      positions[messageIndex] = {
        message: result.length - 1,
        content: result[result.length - 1].content.length - 1,
      };
      continue;
    }
  }
  return result;
}

function toBedrockTool(schema: LLMToolSchema): BedrockTool {
  return {
    toolSpec: {
      name: schema.name,
      description: schema.description,
      inputSchema: { json: { ...schema.inputSchema } },
    },
  };
}

function bedrockClaudeFamily(model: string): string | undefined {
  const route = bedrockModelArn(model);
  if (route?.kind === 'application-inference-profile') return undefined;
  const id = route?.id ?? model;
  return /^(?:[a-z]+\.)?anthropic\./.test(id) ? anthropicModelFamily(id) : undefined;
}

/**
 * The Converse ToolResultBlock status is documented for Amazon Nova and
 * Claude 3 and 4. Only recognizable Bedrock model routes qualify.
 * https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_ToolResultBlock.html
 */
function supportsBedrockToolResultStatus(model: string): boolean {
  const arn = bedrockModelArn(model);
  if (arn?.kind === 'application-inference-profile') return false;

  const id = arn?.id ?? model;
  if (/^(?:[a-z]+\.)?anthropic\./.test(id)) {
    const family = bedrockClaudeFamily(model);
    return family !== undefined && /^claude-(?:3-|[a-z]+-4(?:-|$))/.test(family);
  }

  // The listed Nova text model IDs and their exact system profiles already
  // have verified identities in the Bedrock model table.
  if (id === 'amazon.nova-premier-v1:0' || id === 'us.amazon.nova-premier-v1:0') return true;
  return (
    /^(?:[a-z]+\.)?amazon\.nova-(?:micro|lite|pro|2-lite)-/.test(id) &&
    bedrockCacheFacts(id) !== undefined
  );
}
