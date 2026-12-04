import type { CacheMarker } from '../cache/types.js';
import type { LLMRequest } from './types.js';

interface SystemCachePrefix {
  readonly system: string;
  readonly model: string;
  readonly end: number;
  readonly markers: readonly CacheMarker[];
}

// Same-model request copies can carry this list. A copied/replaced list has
// only ordinary tool markers, so a reader without the binding cannot place a
// point after the dynamic part of the prompt.
const issued = new WeakMap<readonly CacheMarker[], SystemCachePrefix>();

/** The final Agent composition calls this only when the system includes recall.
 * An unknown or stale offset still removes the system and later message offers. */
export function withSystemCachePrefix(
  request: LLMRequest,
  composedSystem: string,
  end: number | undefined,
): LLMRequest {
  const offers = request.cacheMarkers;
  if (!offers) return request;
  if (issued.has(offers)) return { ...request, cacheMarkers: [...offers] };
  if (!offers.some((marker) => marker.field !== 'tools')) return request;
  const markers = offers
    .filter(
      (marker) =>
        marker.field === 'tools' ||
        (marker.field === 'system' &&
          Number.isSafeInteger(marker.boundaryIndex) &&
          marker.boundaryIndex >= 0),
    )
    .map((marker) => Object.freeze({ ...marker }));
  const tools = Object.freeze(markers.filter((marker) => marker.field === 'tools'));
  if (
    request.systemPrompt === composedSystem &&
    end !== undefined &&
    Number.isSafeInteger(end) &&
    end > 0 &&
    end < composedSystem.length &&
    markers.some((marker) => marker.field === 'system')
  ) {
    // Do not turn a surrogate pair into two replacement characters on the wire.
    const before = composedSystem.charCodeAt(end - 1);
    const after = composedSystem.charCodeAt(end);
    if (!(before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff))
      issued.set(tools, { system: composedSystem, model: request.model, end, markers });
  }
  return { ...request, cacheMarkers: tools };
}

/** Only a native encoder that can place the point on the verified prefix uses this. */
export function nativeSystemCachePrefix(
  markers: readonly CacheMarker[] | undefined,
  system: string | undefined,
  model: string,
): SystemCachePrefix | undefined {
  const prefix = markers && issued.get(markers);
  return prefix && prefix.system === system && prefix.model === model ? prefix : undefined;
}
