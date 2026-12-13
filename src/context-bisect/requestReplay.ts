import type { LLMChunk, LLMProvider, LLMRequest, LLMResponse } from '../provider-contract/types.js';
import { interventionErrorOf, providerInterventionOf } from '../provider-contract/intervention.js';
import type { ArmRunner } from './arms/types.js';
import { armConfigKey } from './arms/validate.js';
import { promptOccurrences } from './promptOccurrences.js';
import { takeRequestReplayTicket } from './requestReplayEvidence.js';
import type { AblationSpec } from './types.js';

/** One exact piece of the captured system prompt, in its original order. */
export interface CapturedSystemPiece {
  /** Study-local occurrence name. Give repeated occurrences different names. */
  readonly id: string;
  readonly text: string;
  /** Explicit permission to remove this piece. Order arms may move it. */
  readonly removable?: boolean;
}

export interface CapturedRequestReplayOptions {
  /** Original JSON bytes (as UTF-8 text) at the provider adapter's LLMRequest port. */
  readonly requestJson: string;
  readonly adapter: LLMProvider;
  readonly method: 'complete' | 'stream';
  /** Complete partition of systemPrompt. Capture this alongside the request. */
  readonly systemPieces: readonly CapturedSystemPiece[];
  /** Exact delimiter separating the captured pieces. */
  readonly separator: string;
  /** Optional projection of the single response, for example to an outcome code. */
  readonly outputOf?: (response: LLMResponse) => string;
  readonly signal?: AbortSignal;
}

/** Removal of exact occurrences from one captured request's system prompt. */
export interface SystemPieceRemoval {
  readonly kind: 'system-piece';
  readonly excludeSystemPieceIds: readonly string[];
}

/** The request replay accepts exact piece removals alongside the existing spec vocabulary. */
export type CapturedAblationRunner = (
  specs: readonly (AblationSpec | SystemPieceRemoval)[],
  repetition: { readonly rep?: number; readonly seed: number },
) => Promise<{ readonly output: string }>;

export interface CapturedRequestReplay {
  readonly armRunner: ArmRunner;
  readonly ablationRunner: CapturedAblationRunner;
}

interface IssuedOrder {
  readonly capture: object;
  readonly plan: string;
  readonly armId: string;
  readonly ticket: object;
  readonly request: object;
  readonly unchanged: boolean;
  readonly ids: readonly string[];
}

// Results are branded by the exact replay invocation in this process. Keep the
// request and piece text out of the result, manifest, and evidence map.
const issuedOrders = new WeakMap<object, IssuedOrder>();

/** @internal Read the request order for a freshly returned replay result. */
export function issuedOrderOf(result: object): IssuedOrder | undefined {
  return issuedOrders.get(result);
}

function replayRefusal(reason: string): never {
  throw new Error(`createCapturedRequestReplay: ${reason}`);
}

function orderedPieces(
  original: readonly CapturedSystemPiece[],
  order: readonly string[] | undefined,
): readonly CapturedSystemPiece[] {
  if (order === undefined) return original;
  const names = promptOccurrences(order, 'systemOrder');
  const byId = new Map(original.map((piece) => [piece.id, piece]));
  if (names.length !== original.length || new Set(names).size !== original.length) {
    replayRefusal('systemOrder must name each remaining piece exactly once');
  }
  return names.map((id) => byId.get(id) ?? replayRefusal('systemOrder names an unknown piece'));
}

async function streamResponse(stream: AsyncIterable<LLMChunk>): Promise<LLMResponse> {
  for await (const chunk of stream) {
    if (chunk.done && chunk.response !== undefined) return chunk.response;
    if (chunk.done) break;
  }
  return replayRefusal('stream ended without an authoritative response');
}

/**
 * Replay one captured provider-port request using the supplied adapter. Checks
 * exact JSON reconstruction before creating the runners. Each repetition sends
 * a fresh copy and returns a single response. The adapter owns transport.
 */
export function createCapturedRequestReplay(
  options: CapturedRequestReplayOptions,
): CapturedRequestReplay {
  const { adapter, method, requestJson, separator, outputOf, signal } = options;
  const complete = adapter.complete;
  const stream = adapter.stream;
  const provider = adapter.name;
  if (method !== 'complete' && method !== 'stream') replayRefusal('unknown dispatch method');
  if (method === 'stream' && stream === undefined) replayRefusal('adapter has no stream method');

  let original: LLMRequest;
  try {
    original = JSON.parse(requestJson);
  } catch {
    return replayRefusal('capture is not valid request JSON');
  }
  if (typeof original?.model !== 'string' || !Array.isArray(original.messages)) {
    replayRefusal('expected a serialized LLMRequest');
  }
  const messages: LLMRequest['messages'] = original.messages;
  if (
    typeof separator !== 'string' ||
    messages.some(
      (message) =>
        message === null || typeof message !== 'object' || typeof message.content !== 'string',
    )
  ) {
    replayRefusal('expected plain text message objects and an exact system piece delimiter');
  }
  if (
    Object.hasOwn(original, 'signal') ||
    messages.some(
      (message) =>
        message.replay !== undefined ||
        message.thinkingBlocks?.length ||
        message.toolCalls?.some((call) => call.providerMeta !== undefined),
    )
  ) {
    replayRefusal('capture contains live signal state or preserved reasoning');
  }

  const pieces = promptOccurrences(options.systemPieces, 'systemPieces').map(
    ({ id, text, removable }) => ({ id, text, removable }),
  );
  if (
    pieces.some(
      ({ id, text }) =>
        typeof id !== 'string' || !id.trim() || typeof text !== 'string' || !text.length,
    ) ||
    new Set(pieces.map(({ id }) => id)).size !== pieces.length
  ) {
    replayRefusal('system pieces must be nonempty and have unique occurrence names');
  }
  const originalSystem = pieces.map((piece) => piece.text).join(separator);
  const reconstructed = { ...original };
  if (pieces.length > 0 || Object.hasOwn(original, 'systemPrompt')) {
    Object.assign(reconstructed, { systemPrompt: originalSystem });
  }
  if (JSON.stringify(reconstructed) !== requestJson) {
    replayRefusal('unchanged reconstruction differs from the captured request bytes');
  }

  const capture = {};
  const run = async (
    specs: readonly (AblationSpec | SystemPieceRemoval)[],
    order?: readonly string[],
    study?: { readonly arm: Parameters<ArmRunner>[0]; readonly repetition: object },
  ) => {
    const removedPieces = new Set<string>();
    const removedTools = new Set<string>();
    for (const spec of specs) {
      switch (spec.kind) {
        case 'system-piece':
          for (const id of spec.excludeSystemPieceIds) removedPieces.add(id);
          break;
        case 'tool':
          for (const name of spec.ignoredTools) removedTools.add(name);
          break;
        default:
          replayRefusal('captured replay only supports explicit system piece and tool removal');
      }
    }
    for (const id of removedPieces) {
      if (!pieces.some((piece) => piece.id === id && piece.removable === true)) {
        replayRefusal('unknown or protected system piece');
      }
    }

    const remaining = orderedPieces(
      pieces.filter(({ id }) => !removedPieces.has(id)),
      order,
    );
    const ids = remaining.map(({ id }) => id);
    const systemChanged = removedPieces.size > 0 || ids.some((id, i) => id !== pieces[i].id);
    if ((systemChanged || removedTools.size > 0) && original.cacheMarkers?.length) {
      replayRefusal('changes would require requalifying the captured cache markers');
    }

    const request: LLMRequest = JSON.parse(requestJson);
    if (systemChanged) {
      const replacement = remaining.map(({ text }) => text).join(separator);
      if (replacement === original.systemPrompt)
        replayRefusal('system piece change preserves identical bytes');
      if (remaining.length === 0) delete (request as { systemPrompt?: string }).systemPrompt;
      else Object.assign(request, { systemPrompt: replacement });
    }
    if (removedTools.size > 0) applyToolRemoval(request, removedTools);
    signal?.throwIfAborted();
    const ticket = study === undefined ? undefined : takeRequestReplayTicket(study.repetition);
    const issued =
      ticket === undefined || study === undefined
        ? undefined
        : {
            capture,
            ids,
            plan: armConfigKey(study.arm),
            armId: study.arm.id,
            ticket: ticket.id,
            ...identifyRequest(request, requestJson, ticket.identifyRequest),
          };
    const dispatched = signal === undefined ? request : { ...request, signal };
    const response =
      method === 'stream' && stream !== undefined
        ? await streamResponse(stream.call(adapter, dispatched))
        : await complete.call(adapter, dispatched);
    signal?.throwIfAborted();
    const intervention = providerInterventionOf(response);
    if (intervention !== undefined && intervention.outcome !== 'masked') {
      throw interventionErrorOf(intervention);
    }
    const manifest = Object.freeze({ llm: Object.freeze({ provider, model: original.model }) });
    const result = Object.freeze({
      output: outputOf === undefined ? response.content : outputOf(response),
      manifest,
    });
    if (issued !== undefined) issuedOrders.set(result, issued);
    return result;
  };

  return {
    armRunner: (arm, repetition) =>
      run(
        [
          ...(arm.ablations ?? []),
          ...(arm.systemPieceRemoval === undefined ? [] : [arm.systemPieceRemoval]),
        ],
        arm.systemOrder,
        { arm, repetition },
      ),
    ablationRunner: (specs) => run(specs),
  };
}

function identifyRequest(
  request: LLMRequest,
  originalJson: string,
  intern: (json: string) => object,
): { readonly request: object; readonly unchanged: boolean } {
  const json = JSON.stringify(request);
  return { request: intern(json), unchanged: json === originalJson };
}

function applyToolRemoval(request: LLMRequest, removed: ReadonlySet<string>): void {
  if (request.messages.some((message) => message.role === 'tool' || message.toolCalls?.length)) {
    replayRefusal('tool removal requires a request without prior tool calls or results');
  }
  for (const name of removed) {
    if (
      request.toolChoice?.name === name ||
      request.tools?.filter((tool) => tool.name === name).length !== 1
    ) {
      replayRefusal('tool is missing, ambiguous or forced');
    }
  }
  Object.assign(request, { tools: request.tools?.filter((tool) => !removed.has(tool.name)) });
}
