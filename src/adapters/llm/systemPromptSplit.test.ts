/**
 * `splitSystemPrompt` — the one cut both breakpoint wires make, and its use on
 * the Anthropic body (`anthropicCacheWire.ts · applyCacheMarkers`).
 */
import { describe, expect, it } from 'vitest';
import { applyCacheMarkers } from './anthropicCacheWire.js';
import { splitSystemPrompt } from './systemPromptSplit.js';

describe('splitSystemPrompt', () => {
  it('unit: cuts at the length; the separator opens the second part', () => {
    expect(splitSystemPrompt('base\n\nclock', 4)).toEqual(['base', '\n\nclock']);
  });

  it('boundary: no length, a length at either end or past it, a non-integer → no cut', () => {
    for (const n of [undefined, 0, -1, 5, 6, 2.5, Number.NaN, Number.POSITIVE_INFINITY])
      expect(splitSystemPrompt('abcde', n)).toBeUndefined();
  });

  it('boundary: a blank part is not a block — no cut', () => {
    expect(splitSystemPrompt('base\n\n  ', 4)).toBeUndefined();
    expect(splitSystemPrompt(' \n\nclock', 1)).toBeUndefined();
  });

  it('property: a cut never changes the text — the two parts concatenate to it', () => {
    const texts = ['', 'a', 'base\n\nclock', '  lead', 'tail  ', 'émoji 🙂 text', '\n\n\n', 'x\ny'];
    for (const text of texts) {
      for (let n = -2; n <= text.length + 2; n++) {
        const cut = splitSystemPrompt(text, n);
        if (cut === undefined) continue;
        expect(cut[0] + cut[1]).toBe(text);
        expect(cut[0]).toHaveLength(n);
        expect(cut[0].trim()).not.toBe('');
        expect(cut[1].trim()).not.toBe('');
      }
    }
  });
});

describe('applyCacheMarkers — the system prompt as two blocks', () => {
  const body = () => ({ system: 'base\n\nclock' as unknown, messages: [] });

  it('unit: prefixChars marks the prefix block only', () => {
    const b = body();
    applyCacheMarkers(b, [{ field: 'system', boundaryIndex: 0, ttl: 'short', prefixChars: 4 }]);
    expect(b.system).toEqual([
      { type: 'text', text: 'base', cache_control: { type: 'ephemeral' } },
      { type: 'text', text: '\n\nclock' },
    ]);
  });

  it('unit: the long TTL rides on the prefix block', () => {
    const b = body();
    applyCacheMarkers(b, [{ field: 'system', boundaryIndex: 0, ttl: 'long', prefixChars: 4 }]);
    expect((b.system as { cache_control?: unknown }[])[0]!.cache_control).toEqual({
      type: 'ephemeral',
      ttl: '1h',
    });
  });

  it('boundary: no prefixChars → the whole prompt is one marked block, as before', () => {
    const b = body();
    applyCacheMarkers(b, [{ field: 'system', boundaryIndex: 0, ttl: 'short' }]);
    expect(b.system).toEqual([
      { type: 'text', text: 'base\n\nclock', cache_control: { type: 'ephemeral' } },
    ]);
  });
});
