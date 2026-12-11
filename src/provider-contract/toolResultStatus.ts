import type { LLMProvider, LLMRequest } from './types.js';

/** A decorated call can carry the bit internally until it chooses a side. */
export function toolResultStatusRequestFor(provider: LLMProvider, request: LLMRequest): LLMRequest {
  if (
    provider.carriesToolResultStatus === true ||
    !request.messages.some((message) => 'toolResultStatus' in message)
  ) {
    return request;
  }
  return {
    ...request,
    messages: request.messages.map((message) => {
      if (!('toolResultStatus' in message)) return message;
      const { toolResultStatus: _unsupported, ...ordinary } = message;
      void _unsupported;
      return ordinary;
    }),
  };
}
