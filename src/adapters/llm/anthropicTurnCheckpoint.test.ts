import { describe, expect, it } from 'vitest';
import type { CacheMarker } from '../../cache/types.js';
import { sha256Hex } from '../../lib/sha256.js';
import { buildMessagesBody } from './anthropicMessagesWire.js';

const model = 'claude-sonnet-4-6';
const text = 'Base\n\nMemo\n\nClock';
const stable: CacheMarker = {
  field: 'system',
  boundaryIndex: 0,
  prefixChars: 4,
  ttl: 'long',
  reason: 'base',
};
const named: CacheMarker = {
  field: 'system',
  boundaryIndex: 1,
  prefixChars: 10,
  ttl: 'short',
  reason: 'turn',
  turnCheckpoint: { model, promptDigest: sha256Hex(text) },
};

function body(cacheMarkers: CacheMarker[], systemPrompt = text, servedModel = model) {
  return buildMessagesBody(
    {
      model,
      systemPrompt,
      cacheMarkers,
      messages: ['a', 'b', 'c'].map((content) => ({ role: 'user', content })),
    },
    {
      model: servedModel,
      provider: 'anthropic',
      thinkingMode: () => 'adaptive',
      maxTokensDefault: 100,
    },
  );
}

describe('Messages final checkpoint binding', () => {
  it('requires the exact final model and text, including the unmarked tail', () => {
    const pair = [stable, named];
    expect(body(pair).system).toHaveLength(3);
    expect(body(pair, text, 'other')).toEqual(body([stable]));
    const changed = text.replace('Clock', 'Other');
    expect(body(pair, changed)).toEqual(body([stable], changed));
  });
  it('requires a single short, adjacent, nonblank cut after the stable block', () => {
    expect(body([named])).toEqual(body([]));
    const ordinary = body([stable]);
    expect(body([stable, named, named])).toEqual(ordinary);
    expect(body([stable, stable, named])).toEqual(ordinary);
    for (const change of [
      { ttl: 'long' as const },
      { boundaryIndex: 2 },
      { turnCheckpoint: undefined },
      { prefixChars: 4 },
      { prefixChars: 5 },
      { prefixChars: 10.5 },
      { prefixChars: text.length + 1 },
    ])
      expect(body([stable, { ...named, ...change }])).toEqual(ordinary);
  });
  it('preserves four ordinary points ahead of an excess request', () => {
    const full: CacheMarker[] = [
      stable,
      ...[0, 1, 2].map((boundaryIndex) => ({
        field: 'messages' as const,
        boundaryIndex,
        ttl: 'short' as const,
        reason: 'ordinary',
      })),
    ];
    expect(body([...full, named])).toEqual(body(full));
  });
});
