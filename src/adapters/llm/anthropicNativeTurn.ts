import { throwIfAborted } from '../../lib/abort.js';
import { forbidAutomaticReplay } from '../../provider-contract/replaySafety.js';
import type { LLMResponse, WireToolManifest } from '../../provider-contract/types.js';
import { readCacheUsage } from './anthropicCacheWire.js';
import type { AnthropicMessage } from './anthropicMessagesWire.js';

const ANSWER_STOPS = new Set(['end_turn', 'max_tokens', 'model_context_window_exceeded']);

export class IncompleteNativeTurn extends Error {
  readonly retryable = false;

  constructor() {
    super('Native structured output requires a completed answer or a matching tool turn.');
  }
}

export function admitNativeTurn(
  message: AnthropicMessage,
  native?: boolean | AnthropicNativeStream,
): AnthropicMessage {
  if (!native) return message;
  return native === true ? completedTurn(message) : native.admit(message);
}

// Check the stop before reading content. A malformed block cannot convert a
// refusal into a retryable error or a tool proposal.
export function nativeRefusal(
  usage: Partial<AnthropicMessage['usage']> | undefined,
  cause?: unknown,
): LLMResponse {
  const input = usage?.input_tokens;
  const output = usage?.output_tokens;
  if (
    input === undefined ||
    output === undefined ||
    !Number.isSafeInteger(input) ||
    !Number.isSafeInteger(output) ||
    input < 0 ||
    output < 0
  ) {
    throw forbidAutomaticReplay(
      Object.assign(new Error('Native refusal without usable token counts.', { cause }), {
        stopReason: 'refusal',
        retryable: false,
      }),
    );
  }
  return {
    content: '',
    toolCalls: [],
    stopReason: 'refusal',
    usage: { input, output, ...readCacheUsage(usage) },
  };
}

function completedTurn(message: AnthropicMessage): AnthropicMessage {
  if (
    !Array.isArray(message.content) ||
    message.content.some(
      (block) => !block || (block.type === 'text' && typeof block.text !== 'string'),
    )
  )
    throw new IncompleteNativeTurn();
  const tools = message.content.some((block) => block.type === 'tool_use');
  if (tools ? message.stop_reason === 'tool_use' : ANSWER_STOPS.has(message.stop_reason))
    return message;
  throw new IncompleteNativeTurn();
}

interface Frame {
  type?: unknown;
  message?: { id?: unknown; usage?: Partial<AnthropicMessage['usage']> };
  usage?: Partial<AnthropicMessage['usage']>;
  delta?: { stop_reason?: unknown; type?: unknown; text?: unknown };
  content_block?: { type?: unknown; text?: unknown };
  index?: number;
}

/** Terminal evidence from the actual stream, independent of any assembled reply. */
export class AnthropicNativeStream {
  private readonly blocks = new Map<number, string>();
  private readonly open = new Set<number>();
  private reason?: string;
  private ended = false;
  private invalid = false;
  private id?: string;
  private refused = false;
  private usage: Partial<AnthropicMessage['usage']> = {};

  get sawRefusal(): boolean {
    return this.refused;
  }

  /** A witnessed refusal survives a later transport failure. Use only
   * observed counters and leave final usage and replay unattested. */
  interrupted(
    error: unknown,
    signal: AbortSignal | undefined,
    wireManifest: WireToolManifest,
  ): LLMResponse {
    throwIfAborted(signal);
    if (!this.refused) throw error;
    return { ...nativeRefusal(this.usage, error), wireManifest };
  }

  refusal(final?: AnthropicMessage['usage']): LLMResponse {
    return nativeRefusal(final ?? (this.refused ? this.usage : undefined));
  }

  rejectLayout(): void {
    this.invalid = true;
  }

  observe(type: string, data: unknown): void {
    const frame = data as Frame | undefined;
    if (frame?.delta?.stop_reason === 'refusal' && !this.refused) {
      // A contradictory event name cannot undo a refusal on the wire.
      this.refused = true;
      this.usage = { ...this.usage, ...frame.usage, output_tokens: frame.usage?.output_tokens };
    }
    if (type === 'ping' && frame?.type === type) return;
    if (
      (frame?.content_block?.type === 'text' && typeof frame.content_block.text !== 'string') ||
      (frame?.delta?.type === 'text_delta' && typeof frame.delta.text !== 'string')
    )
      this.invalid = true;
    if (frame?.type !== type || this.ended) this.invalid = true;
    if (type === 'message_delta') {
      const reason = frame?.delta?.stop_reason;
      if (typeof reason !== 'string' || this.reason !== undefined || this.open.size)
        this.invalid = true;
      else this.reason = reason;
    } else if (type === 'message_stop') {
      if (this.reason === undefined) this.invalid = true;
      this.ended = true;
    } else if (type === 'message_start') {
      const id = frame?.message?.id;
      if (
        this.reason !== undefined ||
        this.id !== undefined ||
        this.blocks.size ||
        typeof id !== 'string'
      )
        this.invalid = true;
      else {
        this.id = id;
        this.usage = { ...frame?.message?.usage };
      }
    } else if (type.startsWith('content_block_')) {
      const index = frame?.index;
      if (
        this.reason !== undefined ||
        index === undefined ||
        !Number.isSafeInteger(index) ||
        index < 0
      ) {
        this.invalid = true;
        return;
      }
      if (type === 'content_block_start') {
        const kind = frame?.content_block?.type;
        if (typeof kind !== 'string' || this.blocks.has(index)) this.invalid = true;
        else {
          this.blocks.set(index, kind);
          this.open.add(index);
        }
      } else if (!this.open.has(index)) this.invalid = true;
      else if (type === 'content_block_stop') this.open.delete(index);
    } else if (type === 'error') this.invalid = true;
  }

  admit(message: AnthropicMessage): AnthropicMessage {
    if (
      this.invalid ||
      !this.ended ||
      this.open.size ||
      this.reason !== message.stop_reason ||
      !this.id ||
      this.id !== message.id ||
      this.blocks.size !== message.content.length ||
      message.content.some((block, index) => this.blocks.get(index) !== block.type)
    )
      throw new IncompleteNativeTurn();
    return completedTurn(message);
  }
}
