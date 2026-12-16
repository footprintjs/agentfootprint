import { isSlash, trimTrailing } from '../../lib/linearText.js';
import type {
  InvokeModelGatewayOptions,
  InvokeModelGatewayKey,
  InvokeModelGatewayError,
} from './InvokeModelGatewayProvider.js';

/** Keep option validation independent of the provider's runtime module. */
export function readGatewayOptions(
  options: InvokeModelGatewayOptions,
  GatewayError: typeof InvokeModelGatewayError,
) {
  function checkedTimeout(raw: number | undefined): number | undefined {
    if (raw === undefined) return undefined;
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
      throw new GatewayError({
        reason: 'invalid-options',
        message: `timeoutMs must be a positive number of milliseconds, got ${JSON.stringify(raw)}.`,
      });
    }
    return raw;
  }

  function checkedBaseUrl(raw: string): string {
    let url: URL | undefined;
    try {
      url = new URL(raw);
    } catch {
      url = undefined;
    }
    if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
      throw new GatewayError({
        reason: 'invalid-options',
        message: `baseUrl must be an http(s) URL, got ${JSON.stringify(raw)}.`,
      });
    }
    return trimTrailing(raw, isSlash);
  }

  function checkedHeader(raw: string): string {
    // RFC 9110 token characters — a header name the fetch API will accept.
    if (typeof raw !== 'string' || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(raw)) {
      throw new GatewayError({
        reason: 'invalid-options',
        message: `apiKeyHeader must be a header name such as 'api-key', got ${JSON.stringify(
          raw,
        )}.`,
      });
    }
    return raw;
  }

  function checkKeySource(source: InvokeModelGatewayKey): void {
    const ok =
      (typeof source === 'string' && source.length > 0) ||
      typeof source === 'function' ||
      (source !== null && typeof source === 'object' && Object.keys(source).length > 0);
    if (!ok) {
      throw new GatewayError({
        reason: 'invalid-options',
        message:
          'apiKey is required: a key, a map from model id to key, or a function of the model id.',
      });
    }
  }

  const baseUrl = checkedBaseUrl(options.baseUrl);
  const apiKeyHeader = checkedHeader(options.apiKeyHeader);
  checkKeySource(options.apiKey);
  const timeoutMs = checkedTimeout(options.timeoutMs);
  return { baseUrl, apiKeyHeader, timeoutMs };
}
