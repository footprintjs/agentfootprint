/**
 * BrowserAnthropicProvider — fetch-based Anthropic adapter for browsers.
 *
 * Pattern: Adapter (GoF). Zero peer dependencies — uses global `fetch`.
 * Role:    Outer ring. Same `LLMProvider` contract as `AnthropicProvider`,
 *          but skips `@anthropic-ai/sdk` (which doesn't bundle cleanly
 *          for browser). Aimed at playgrounds / prototypes where the
 *          user supplies their own key.
 * Emits:   N/A.
 *
 * Anthropic requires the `anthropic-dangerous-direct-browser-access: true`
 * header for direct browser-to-API calls. This is intentional — production
 * apps should proxy through a backend.
 *
 * ─── Limitations ────────────────────────────────────────────────────
 *
 * • Multi-modal NOT supported.
 * • Browser CORS — works because Anthropic explicitly allows the
 *   dangerous-direct header. Future API changes could require a proxy.
 */

import type {
  LLMCallHooks,
  LLMChunk,
  LLMProvider,
  LLMRequest,
  LLMResponse,
  WireRole,
} from '../../provider-contract/types.js';
import { asContextWindowExceeded } from '../../provider-contract/contextWindow.js';
import { abortErrorOf, bodyChunks, throwIfAborted, untilAborted } from '../../lib/abort.js';
import { ANTHROPIC_PROMPT_CACHING } from './anthropicCacheWire.js';
import { thinkingModeWith } from './anthropicThinkingWire.js';
import {
  anthropicModelFacts,
  anthropicTakesForcedToolChoice,
  anthropicTakesNativeOutputSchema,
  anthropicThinkingBinding,
  type StatedThinkingBinding,
} from './anthropicModels.js';
import type { ThinkingBinding } from '../../provider-contract/thinkingBinding.js';
import { prepareAnthropicReplay, thinkingReplayBinding } from './anthropicThinkingReplay.js';
import { anthropicThinkingHandler } from '../../thinking/AnthropicThinkingHandler.js';
import type { ThinkingMode } from '../../thinking/types.js';
import {
  assembleAnthropicStream,
  buildMessagesBody,
  fromAnthropicResponse,
  type AnthropicMessage,
  type AnthropicMessagesBody,
  type AnthropicStreamEvent,
} from './anthropicMessagesWire.js';
import { AnthropicNativeStream } from './anthropicNativeTurn.js';
import { AnthropicToolArguments } from './anthropicToolArguments.js';
import { toolManifestOf } from './wireManifest.js';

const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages';
const ANTHROPIC_API_VERSION = '2023-06-01';

// ─── Types (Anthropic API shapes) ──────────────────────────────────
//
// The Messages body, message/tool/response mapping and the stream assembly
// live in anthropicMessagesWire.ts (shared with invokeModelGateway, which puts
// the same body on a different transport). This adapter adds `model` + `stream`.

interface AnthropicRequestBody extends AnthropicMessagesBody {
  model: string;
  stream?: boolean;
}

// ─── Adapter ────────────────────────────────────────────────────────

export interface BrowserAnthropicProviderOptions {
  /** API key. REQUIRED — browser providers don't read env vars. */
  readonly apiKey: string;
  /** Default model when `LLMRequest.model` is `'anthropic'`. */
  readonly defaultModel?: string;
  /** Default max tokens. Default 4096. */
  readonly defaultMaxTokens?: number;
  /** Override the API URL (proxies, edge deployments, mocks). */
  readonly apiUrl?: string;
  /**
   * May the model ask for several tools at once in a single reply?
   * Mirror of `AnthropicProviderOptions.parallelToolCalls` — see there
   * for the full rationale.
   *
   * Anthropic's default is `true` (batching allowed). `false` caps the
   * model at one tool per reply, which keeps every tool result on its
   * own agent iteration so per-iteration analysis can attribute and
   * ablate each source separately. `true`/omitted sends nothing.
   *
   * @default undefined (Anthropic's default — batching allowed)
   */
  readonly parallelToolCalls?: boolean;
  /**
   * Which thinking request a model takes, where the built-in table is not
   * the answer you want — an id behind `apiUrl` it cannot read, or Opus 4.6 /
   * Sonnet 4.6 wanted adaptive. Return `undefined` to use the table. Mirror of
   * `AnthropicProviderOptions.thinkingMode` — see there.
   */
  readonly thinkingMode?: (model: string) => ThinkingMode | undefined;
  /**
   * Whether a model's thinking is bound to its context, for an id the table
   * cannot place. Return `undefined` to use the table. Mirror of
   * `AnthropicProviderOptions.thinkingBinding` — see there.
   */
  readonly thinkingBinding?: StatedThinkingBinding;
  /** @internal Custom fetch implementation for tests / workers. */
  readonly _fetch?: typeof fetch;
}

/**
 * Which roles this wire carries inside `messages`.
 *
 * `'system'` is ABSENT and that is the wire's own rule, not a policy choice:
 * `toAnthropicMessages` drops a `role: 'system'` message because Anthropic
 * takes the system prompt as a separate top-level field. Declaring the truth
 * here is what lets a `slot: 'messages'` injection be refused at run start
 * rather than silently vanish between the recording and the request.
 */
const CARRIES_IN_MESSAGES: readonly WireRole[] = Object.freeze(['user', 'assistant']);

export function browserAnthropic(options: BrowserAnthropicProviderOptions): LLMProvider {
  const apiKey = options.apiKey;
  if (!apiKey) {
    throw new Error(
      'BrowserAnthropicProvider requires `apiKey`. Browser providers do not read environment variables.',
    );
  }
  const apiUrl = options.apiUrl ?? ANTHROPIC_API_URL;
  const defaultModel = options.defaultModel ?? 'claude-sonnet-4-5-20250929';
  const defaultMaxTokens = options.defaultMaxTokens ?? 4096;
  const parallelToolCalls = options.parallelToolCalls;
  const fetchImpl = options._fetch ?? fetch;
  /** The ONE mode function: declared below and used for every body. */
  const modeOf = thinkingModeWith(options.thinkingMode);

  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-api-key': apiKey,
    'anthropic-version': ANTHROPIC_API_VERSION,
    'anthropic-dangerous-direct-browser-access': 'true',
  };

  const provider: LLMProvider = {
    name: 'browser-anthropic',
    carriesInMessages: CARRIES_IN_MESSAGES,
    carriesParallelToolCalls: true,
    carriesForcedToolChoice: true,
    supportsForcedToolChoice: (model) =>
      anthropicTakesForcedToolChoice(modelOf(model, defaultModel)),
    // Preserved thinking's prefix check, per model; an unknown id is bound.
    thinkingBinding: (model) =>
      anthropicThinkingBinding(modelOf(model, defaultModel), options.thinkingBinding),
    // `output_config.format` — the `'native'` output strategy — per model, from
    // the same table (anthropicModels.ts) the body is built with.
    carriesNativeOutputSchema: true,
    supportsNativeOutputSchema: (model) =>
      anthropicTakesNativeOutputSchema(modelOf(model, defaultModel)),
    supportsAutoNativeOutputSchema: (model) =>
      anthropicModelFacts(modelOf(model, defaultModel))?.nativeOutputSchema === true,
    // The same body `anthropic()` builds — `buildMessagesBody` applies the
    // markers — so the same declaration (see anthropicCacheWire.ts).
    promptCaching: ANTHROPIC_PROMPT_CACHING,
    thinkingHandler: anthropicThinkingHandler,
    // …and the same per-model thinking shapes (anthropicThinkingWire.ts).
    thinkingMode: (model) => modeOf(modelOf(model, defaultModel)),
    async complete(req: LLMRequest, hooks?: LLMCallHooks): Promise<LLMResponse> {
      // A cancelled call sends nothing (lib/abort.ts, law 1).
      throwIfAborted(req.signal);
      const preparation = prepareAnthropicReplay(
        req,
        modelOf(req.model, defaultModel),
        'browser-anthropic',
      );
      const body: AnthropicRequestBody = {
        ...buildBody(
          preparation.request,
          defaultModel,
          defaultMaxTokens,
          modeOf,
          parallelToolCalls,
        ),
      };
      const bindingFactory = thinkingReplayBinding(body, preparation.request, body.model);
      const serializedBody = JSON.stringify(body);
      if (preparation.omissions.length > 0) hooks?.onReplayPrepared?.(preparation);
      let response: Response;
      try {
        // The signal rides the fetch, so an abort cancels the request itself;
        // every wait after it (headers, body) is raced against it as well, so
        // an answer that lands after the abort is refused (lib/abort.ts).
        response = await untilAborted(
          fetchImpl(apiUrl, {
            method: 'POST',
            headers,
            body: serializedBody,
            ...(req.signal && { signal: req.signal }),
          }),
          req.signal,
        );
      } catch (err) {
        throw wrapError(err, req.signal);
      }
      if (!response.ok) throw await untilAborted(wrapStatus(response), req.signal);
      const json = (await untilAborted(response.json(), req.signal)) as AnthropicMessage;
      // Manifest read from the FINAL body — the very object JSON.stringify
      // sent — after every transform (wireManifest.ts).
      return {
        ...fromAnthropicResponse(
          json,
          json.id ? bindingFactory(json.id) : undefined,
          undefined,
          body.output_config !== undefined,
        ),
        wireManifest: toolManifestOf(body.tools, body.output_config),
        ...(preparation.omissions.length > 0 && { replayOmissions: preparation.omissions }),
      };
    },
    async *stream(req: LLMRequest, hooks?: LLMCallHooks): AsyncIterable<LLMChunk> {
      throwIfAborted(req.signal);
      const preparation = prepareAnthropicReplay(
        req,
        modelOf(req.model, defaultModel),
        'browser-anthropic',
      );
      const body: AnthropicRequestBody = {
        ...buildBody(
          preparation.request,
          defaultModel,
          defaultMaxTokens,
          modeOf,
          parallelToolCalls,
        ),
        stream: true,
      };
      const toolArguments = new AnthropicToolArguments(body.tools);
      const bindingFactory = thinkingReplayBinding(body, preparation.request, body.model);
      const serializedBody = JSON.stringify(body);
      if (preparation.omissions.length > 0) hooks?.onReplayPrepared?.(preparation);
      let response: Response;
      try {
        response = await untilAborted(
          fetchImpl(apiUrl, {
            method: 'POST',
            headers,
            body: serializedBody,
            ...(req.signal && { signal: req.signal }),
          }),
          req.signal,
        );
      } catch (err) {
        throw wrapError(err, req.signal);
      }
      if (!response.ok) throw await untilAborted(wrapStatus(response), req.signal);
      if (!response.body) throw new Error('[browser-anthropic] response has no body');

      // Malformed tool-argument JSON becomes `{}` here — this adapter's
      // behaviour since it shipped (the gateway adapter refuses instead).
      // The signal rides INTO the parser: each read is raced against it, and
      // the body is cancelled on the way out (lib/abort.ts · bodyChunks).
      const native = body.output_config ? new AnthropicNativeStream() : undefined;
      const wireManifest = toolManifestOf(body.tools, body.output_config);
      const chunks = assembleAnthropicStream(parseSSE(response.body, req.signal), {
        native,
        wireManifest,
        bindingFactory,
        toolArguments,
        replayOmissions: preparation.omissions,
        onMalformedToolArgs: () => ({}),
      });
      if (!native) return yield* chunks;
      let tokenIndex = 0;
      try {
        for await (const chunk of chunks) {
          tokenIndex = chunk.tokenIndex + 1;
          yield chunk;
        }
      } catch (error) {
        const refused = native.interrupted(error, req.signal, wireManifest);
        yield { tokenIndex, content: '', done: true, response: refused };
      }
    },
  };
  return provider;
}

export class BrowserAnthropicProvider implements LLMProvider {
  readonly name = 'browser-anthropic';
  readonly carriesInMessages = CARRIES_IN_MESSAGES;
  readonly carriesParallelToolCalls = true;
  readonly carriesForcedToolChoice = true;
  /** The inner declaration resolves this adapter's shorthand before looking up the model. */
  readonly supportsForcedToolChoice: (model: string) => boolean;
  readonly carriesNativeOutputSchema = true;
  /** The inner declaration resolves this adapter's shorthand before looking up the model. */
  readonly supportsNativeOutputSchema: (model: string) => boolean;
  readonly supportsAutoNativeOutputSchema: (model: string) => boolean;
  readonly promptCaching = ANTHROPIC_PROMPT_CACHING;
  readonly thinkingHandler = anthropicThinkingHandler;
  /** The inner provider's own function — a closure, safe to forward unbound. */
  readonly thinkingMode: (model: string) => ThinkingMode;
  readonly thinkingBinding: (model: string) => ThinkingBinding;
  private readonly inner: LLMProvider;

  constructor(options: BrowserAnthropicProviderOptions) {
    this.inner = browserAnthropic(options);
    this.thinkingMode = this.inner.thinkingMode!;
    this.thinkingBinding = this.inner.thinkingBinding!;
    this.supportsForcedToolChoice = this.inner.supportsForcedToolChoice!;
    this.supportsNativeOutputSchema = this.inner.supportsNativeOutputSchema!;
    this.supportsAutoNativeOutputSchema =
      this.inner.supportsAutoNativeOutputSchema ?? (() => false);
  }

  // `hooks` is FORWARDED, not dropped — see LLMCallHooks in provider-contract/types.ts.
  complete(req: LLMRequest, hooks?: LLMCallHooks): Promise<LLMResponse> {
    return this.inner.complete(req, hooks);
  }

  stream(req: LLMRequest, hooks?: LLMCallHooks): AsyncIterable<LLMChunk> {
    if (!this.inner.stream) throw new Error('stream() unavailable');
    return this.inner.stream(req, hooks);
  }
}

// ─── Internals ──────────────────────────────────────────────────────

/** The model a request goes to — either shorthand is the default model. */
function modelOf(model: string, defaultModel: string): string {
  return model === 'anthropic' || model === 'browser-anthropic' ? defaultModel : model;
}

function buildBody(
  req: LLMRequest,
  defaultModel: string,
  defaultMaxTokens: number,
  thinkingMode: (model: string) => ThinkingMode,
  parallelToolCalls?: boolean,
): AnthropicRequestBody {
  const model = modelOf(req.model, defaultModel);
  // `model` first, then the shared Messages body (anthropicMessagesWire.ts).
  return {
    model,
    ...buildMessagesBody(req, {
      model,
      thinkingMode,
      provider: 'browser-anthropic',
      maxTokensDefault: defaultMaxTokens,
      ...(parallelToolCalls !== undefined && { parallelToolCalls }),
      nativeOutputSchema: anthropicTakesNativeOutputSchema,
    }),
  };
}

/**
 * Parse Anthropic's SSE event stream from a fetch ReadableStream — read under
 * `signal` through `bodyChunks`, which races every read against it and
 * CANCELS the body on every way out (the end, an early stop, an error, an
 * abort), so a stream nobody reads never holds its socket open.
 */
async function* parseSSE(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal | undefined,
): AsyncIterable<AnthropicStreamEvent> {
  const decoder = new TextDecoder();
  let buf = '';
  let previousCR = false;
  for await (const value of bodyChunks(body, signal)) {
    let chunk = decoder.decode(value, { stream: true });
    if (!chunk.length) continue;
    // Normalize SSE line endings across byte reads. A CR is a complete
    // terminator even if the connection ends before the following LF.
    if (previousCR && chunk.startsWith('\n')) chunk = chunk.slice(1);
    previousCR = chunk.endsWith('\r');
    let offset = Math.max(0, buf.length - 1);
    buf += chunk.replace(/\r\n?/gu, '\n');
    let idx;
    while ((idx = buf.indexOf('\n\n', offset)) >= 0) {
      throwIfAborted(signal);
      const raw = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      offset = 0;
      let event = '';
      const dataLines: string[] = [];
      for (const line of raw.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
      }
      // Keep-alives and control-only frames dispatch no SSE event.
      if (!dataLines.length) continue;
      let data: unknown;
      try {
        data = JSON.parse(dataLines.join('\n'));
      } catch {
        data = {};
      }
      // A relay may omit the optional event name. Never overwrite an
      // explicit name with a contradictory payload type.
      const type = (data as { type?: unknown } | null)?.type;
      yield { event: event || (typeof type === 'string' ? type : 'message'), data };
    }
  }
}

async function wrapStatus(response: Response): Promise<Error> {
  let bodyText = '';
  try {
    bodyText = await response.text();
  } catch {
    /* ignore */
  }
  // Same as the browser OpenAI adapter: an HTTP refusal never reaches
  // `wrapError`, and the body is where "prompt is too long" is written.
  const tooBig = asContextWindowExceeded(new Error(bodyText), {
    provider: 'browser-anthropic',
    bodyText,
    status: response.status,
  });
  if (tooBig) return tooBig;
  return Object.assign(
    new Error(
      `[browser-anthropic] ${response.status} ${response.statusText} — ${bodyText.slice(0, 200)}`,
    ),
    {
      name: 'BrowserAnthropicProviderError',
      status: response.status,
    },
  );
}

function wrapError(err: unknown, signal?: AbortSignal): Error {
  // A cancelled call fails AS the cancellation, never as a provider error that
  // a retry would re-send (lib/abort.ts).
  if (signal?.aborted) return abortErrorOf(signal);
  const tooBig = asContextWindowExceeded(err, { provider: 'browser-anthropic' });
  if (tooBig) return tooBig;
  if (err instanceof Error) {
    return Object.assign(new Error(`[browser-anthropic] ${err.message}`), {
      name: 'BrowserAnthropicProviderError',
      cause: err,
    });
  }
  return new Error(`[browser-anthropic] ${String(err)}`);
}
