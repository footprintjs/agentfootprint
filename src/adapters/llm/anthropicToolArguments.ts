/**
 * Role: one completed-JSON owner for Anthropic streamed tool arguments.
 * Consumes already-decoded events; it neither frames SSE nor assembles a
 * message. Original block positions, not provider IDs, associate evidence.
 */
import { emptyObject, toolsWithoutRequiredInput } from './anthropicEmptyInput.js';
import type { LLMResponse } from '../../provider-contract/types.js';

type Failure = NonNullable<LLMResponse['toolCalls'][number]['argumentsFailure']>;
type ToolBlock = { readonly id: string; readonly name: string; readonly input: unknown };
interface ArgumentsBlock {
  readonly id: string;
  readonly name: string;
  readonly initial: unknown;
  readonly parts: string[];
  closed: boolean;
  emptyInput: boolean;
  invalid: boolean;
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Parse once at the completed block boundary; schema validation remains upstream. */
function completedArguments(
  raw: string | undefined,
  initial: unknown,
): {
  input: Record<string, unknown>;
  failure?: Failure;
} {
  let input: unknown = initial;
  if (raw !== undefined) {
    try {
      input = JSON.parse(raw);
    } catch {
      return { input: {}, failure: { reason: 'invalid-json' } };
    }
  }
  if (!object(input)) return { input: {}, failure: { reason: 'invalid-argument-shape' } };
  return { input };
}

/** Per-response raw argument evidence, shared by SDK and fetch adapters. */
export class AnthropicToolArguments {
  private readonly blocks = new Map<number, ArgumentsBlock>();
  private readonly starts = new Map<number, 'thinking' | 'other' | 'closed'>();
  private observedTool = false;
  private ended = false;
  private invalid = false;
  private readonly mayBeEmpty: ReadonlySet<string>;
  private messageId?: string;
  private closedBlocks = 0;
  private zeroByteState: 'start' | 'reading' | 'tool-use' | 'confirmed' | 'refused' = 'start';

  constructor(tools?: readonly { name: string; input_schema: Record<string, unknown> }[]) {
    this.mayBeEmpty = toolsWithoutRequiredInput(tools);
  }

  /** Fetch adapters select an SSE name independently of the decoded payload.
   * Never recover missing bytes across a damaged or contradictory frame. */
  observeFrame(type: string, data: unknown): void {
    const payload = object(data) ? data : {};
    if (payload.type !== type && !(type === 'ping' && payload.type === undefined)) {
      this.zeroByteState = 'refused';
    }
    this.observe({ ...payload, type });
  }

  /** Record the block lifetime for completed tool arguments and live thinking admission. */
  observe(event: unknown): void {
    // Only zero-byte recovery requires a fully ordered message. Ordinary
    // JSON continues to use the original per-block integrity checks below.
    if (!object(event) || event.type === 'error') {
      this.zeroByteState = 'refused';
      return;
    }
    if (event.type === 'message_start') {
      const id = object(event.message) ? event.message.id : undefined;
      if (this.zeroByteState === 'start' && typeof id === 'string' && id) {
        this.messageId = id;
        this.zeroByteState = 'reading';
      } else this.zeroByteState = 'refused';
      return;
    }
    if (event.type === 'message_delta') {
      this.zeroByteState =
        this.zeroByteState === 'reading' &&
        !this.ended &&
        object(event.delta) &&
        event.delta.stop_reason === 'tool_use'
          ? 'tool-use'
          : 'refused';
      return;
    }
    if (event.type === 'message_stop') {
      if (this.ended) this.invalid = true;
      this.ended = true;
      return;
    }
    if (
      !['content_block_start', 'content_block_delta', 'content_block_stop'].includes(
        String(event.type),
      )
    )
      return;
    if (this.zeroByteState !== 'reading') this.zeroByteState = 'refused';
    if (
      event.type === 'content_block_start' &&
      object(event.content_block) &&
      event.content_block.type === 'tool_use'
    )
      this.observedTool = true;
    const index = event.index;
    if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0) {
      this.invalid = true;
      return;
    }
    if (this.ended) this.invalid = true;
    if (event.type === 'content_block_start') {
      if (index !== this.starts.size) this.zeroByteState = 'refused';
      if (this.starts.has(index)) {
        this.invalid = true;
        this.starts.set(index, 'other');
        return;
      }
      const block = event.content_block;
      if (!object(block) || typeof block.type !== 'string') this.zeroByteState = 'refused';
      this.starts.set(index, object(block) && block.type === 'thinking' ? 'thinking' : 'other');
      if (
        object(block) &&
        block.type === 'tool_use' &&
        typeof block.id === 'string' &&
        typeof block.name === 'string'
      ) {
        this.blocks.set(index, {
          id: block.id,
          name: block.name,
          initial: block.input,
          emptyInput: emptyObject(block.input),
          parts: [],
          closed: false,
          invalid: false,
        });
      }
      return;
    }
    const block = this.blocks.get(index);
    const state = this.starts.get(index);
    if (state === undefined || state === 'closed') this.zeroByteState = 'refused';
    if (event.type === 'content_block_stop') {
      this.closedBlocks++;
      if (state === undefined) this.invalid = true;
      this.starts.set(index, 'closed');
      if (block) {
        if (block.closed) block.invalid = true;
        block.closed = true;
      }
      return;
    }
    const delta = event.delta;
    if (block && (!object(delta) || delta.type !== 'input_json_delta')) block.emptyInput = false;
    if (object(delta) && delta.type === 'input_json_delta') {
      if (!block) {
        this.invalid = true;
        return;
      }
      if (block.closed || typeof delta.partial_json !== 'string') block.invalid = true;
      else block.parts.push(delta.partial_json);
    } else if (
      block &&
      object(delta) &&
      ['text_delta', 'thinking_delta', 'signature_delta', 'citations_delta'].includes(
        String(delta.type),
      )
    )
      block.invalid = true;
  }

  /** Only an open, public thinking block can contribute live display text. */
  hasOpenThinkingBlock(index: number | undefined): boolean {
    return !this.ended && index !== undefined && this.starts.get(index) === 'thinking';
  }

  /** EOF/abort is not a completed response, even if an SDK exposes a partial object. */
  assertTerminal(final: {
    id: string;
    stopReason: string | undefined;
    blockCount: number;
    hasTools?: boolean;
    completeLayout?: boolean;
  }): void {
    if (!this.ended && (final.hasTools || this.observedTool))
      throw new Error(
        'Anthropic stream ended without message_stop; no completed response is available.',
      );
    this.zeroByteState =
      this.zeroByteState === 'tool-use' &&
      this.ended &&
      this.messageId === final.id &&
      final.stopReason === 'tool_use' &&
      final.completeLayout !== false &&
      this.starts.size === this.closedBlocks &&
      this.closedBlocks === final.blockCount
        ? 'confirmed'
        : 'refused';
  }

  /** A finite refusal, never an SDK's partial/repaired object, for unsafe input. */
  finish(
    index: number,
    tool: ToolBlock,
  ): { input: Record<string, unknown>; failure?: Failure; raw: string } {
    const block = this.blocks.get(index);
    const raw = block?.parts.join('') ?? '';
    if (
      this.invalid ||
      !block ||
      !block.closed ||
      block.invalid ||
      block.id !== tool.id ||
      block.name !== tool.name
    ) {
      return { input: {}, failure: { reason: 'incomplete-stream' }, raw };
    }
    // A closed call without input emits only a zero-byte input_json_delta.
    // Never trim actual bytes, parse the SDK's repaired object or infer a stop.
    if (
      block.parts.length > 0 &&
      raw === '' &&
      this.zeroByteState === 'confirmed' &&
      block.id.length > 0 &&
      this.mayBeEmpty.has(block.name) &&
      block.emptyInput &&
      emptyObject(block.initial) &&
      emptyObject(tool.input)
    ) {
      return { input: {}, raw };
    }
    return { ...completedArguments(block.parts.length ? raw : undefined, block.initial), raw };
  }
}
