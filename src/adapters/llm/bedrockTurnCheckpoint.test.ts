import { describe, it, expect } from 'vitest';
import { buildInput } from './BedrockProvider/request.js';
import { bedrockCacheFacts } from './bedrockModels.js';
import type { CacheMarker } from '../../cache/types.js';
import type { LLMRequest } from '../../provider-contract/types.js';
import { sha256Hex } from '../../lib/sha256.js';
const model = 'us.anthropic.claude-sonnet-4-6';
const systemPrompt = 'Base.\n\nX\n\nY';
const stable: CacheMarker = {
  field: 'system',
  boundaryIndex: 0,
  prefixChars: 5,
  reason: 'stable',
  ttl: 'long',
};
const named: CacheMarker = {
  field: 'system',
  boundaryIndex: 1,
  prefixChars: 8,
  reason: 'turn',
  ttl: 'short',
  turnCheckpoint: { model, promptDigest: sha256Hex(systemPrompt) },
};
const msg = (index: number): CacheMarker => ({
  field: 'messages',
  boundaryIndex: index,
  reason: 'tail',
  ttl: 'short',
});
function wire(markers: CacheMarker[], changes: Partial<LLMRequest> = {}) {
  const request: LLMRequest = {
    model,
    systemPrompt,
    messages: [0, 1, 2].map((i) => ({ role: 'user', content: String(i) })),
    cacheMarkers: markers,
    ...changes,
  };
  return buildInput(request, request.model, 100, bedrockCacheFacts(request.model));
}
describe('final Bedrock command boundary', () => {
  it('keeps every ordinary point when the budget is full', () => {
    const ordinary = [stable, msg(0), msg(1), msg(2)];
    expect(wire([...ordinary, named])).toEqual(wire(ordinary));
    expect(wire(ordinary).cache.points).toBe(4);
  });
  it('checks the served model and final text before admitting the extra point', () => {
    expect(wire([stable, named]).cache.points).toBe(2);
    for (const changes of [
      { model: 'eu.anthropic.claude-sonnet-4-6' },
      { systemPrompt: 'Base.\n\nZ\n\nY' },
    ]) {
      expect(wire([stable, named], changes)).toEqual(wire([stable], changes));
    }
  });
  it('preserves the legacy treatment of unqualified system markers', () => {
    const ordinary = { ...stable, prefixChars: 8, ttl: 'short' as const };
    expect(wire([stable, ordinary])).toEqual(wire([ordinary]));
  });
});
