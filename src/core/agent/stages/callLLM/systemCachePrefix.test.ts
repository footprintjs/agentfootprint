/**
 * `systemPrefixMarkers` — the system breakpoint, from a committed-piece
 * position to a length of the prompt the provider is handed. Fail-closed: a
 * prefix that cannot be found again in the request loses its marker.
 */
import { describe, expect, it } from 'vitest';
import type { CacheMarker } from '../../../../cache/types.js';
import { joinSystemPrompt } from '../../composeRequest.js';
import { systemPrefixMarkers, type NamedSystemPiece } from './systemCachePrefix.js';

const base: NamedSystemPiece = { source: 'base', rawContent: 'You are a bot.' };
const skill: NamedSystemPiece = { source: 'skill', sourceId: 'triage', rawContent: 'Triage body.' };
const clock: NamedSystemPiece = { source: 'instructions', sourceId: 'clock', rawContent: '09:41' };
const system = (boundaryIndex: number): CacheMarker => ({
  field: 'system',
  boundaryIndex,
  ttl: 'short',
  reason: 'fixture',
});
const tools: CacheMarker = { field: 'tools', boundaryIndex: 2, ttl: 'short', reason: 'fixture' };

describe('systemPrefixMarkers', () => {
  it('unit: text follows the boundary → prefixChars is the joined prefix’s length', () => {
    const pieces = [base, skill, clock];
    const [marker] = systemPrefixMarkers([system(1)], pieces, pieces, joinSystemPrompt(pieces));
    expect(marker).toEqual({ ...system(1), prefixChars: 'You are a bot.\n\nTriage body.'.length });
  });

  it('unit: the boundary is the last piece → the marker is the SAME object (whole prompt)', () => {
    const pieces = [base, skill];
    const markers = [system(1), tools];
    expect(systemPrefixMarkers(markers, pieces, pieces, joinSystemPrompt(pieces))).toEqual(markers);
    expect(systemPrefixMarkers(markers, pieces, pieces, joinSystemPrompt(pieces))[0]).toBe(
      markers[0],
    );
  });

  it('unit: no system marker → the SAME array', () => {
    const markers = [tools];
    expect(systemPrefixMarkers(markers, [base], [base], 'You are a bot.')).toBe(markers);
  });

  it('scenario: request-only pieces appended after the committed ones become the unmarked rest', () => {
    const committed = [base, skill];
    const sent = [...committed, { source: 'instructions', sourceId: 'ontology', rawContent: 'O' }];
    const [marker] = systemPrefixMarkers([system(1)], committed, sent, joinSystemPrompt(sent));
    expect(marker!.prefixChars).toBe(joinSystemPrompt(committed).length);
  });

  it('scenario: text appended to the joined prompt (a reminder line) is part of the rest', () => {
    const pieces = [base];
    const prompt = `${joinSystemPrompt(pieces)}\nReminder.`;
    const [marker] = systemPrefixMarkers([system(0)], pieces, pieces, prompt);
    expect(marker!.prefixChars).toBe('You are a bot.'.length);
  });

  it('scenario: an empty committed piece is not a position — indices count joined pieces', () => {
    const committed = [base, { source: 'fact', sourceId: 'empty', rawContent: '' }, skill, clock];
    const [marker] = systemPrefixMarkers(
      [system(1)],
      committed,
      committed,
      joinSystemPrompt(committed),
    );
    expect(marker!.prefixChars).toBe('You are a bot.\n\nTriage body.'.length);
  });

  it('scenario: a piece rewritten in place keeps the boundary; its new text is what is measured', () => {
    const sent = [base, { ...skill, rawContent: 'Triage body, specialised.' }, clock];
    const [marker] = systemPrefixMarkers(
      [system(1)],
      [base, skill, clock],
      sent,
      joinSystemPrompt(sent),
    );
    expect(marker!.prefixChars).toBe('You are a bot.\n\nTriage body, specialised.'.length);
  });

  it('security: a piece dropped before the boundary → the system marker is left off', () => {
    const out = systemPrefixMarkers(
      [system(1), tools],
      [base, skill, clock],
      [base, clock],
      joinSystemPrompt([base, clock]),
    );
    expect(out).toEqual([tools]);
  });

  it('security: a prompt that does not open with the prefix → the system marker is left off', () => {
    const pieces = [base, clock];
    expect(systemPrefixMarkers([system(0)], pieces, pieces, 'Something else entirely')).toEqual([]);
  });

  it('boundary: a boundary past the pieces, or negative → left off', () => {
    const pieces = [base];
    for (const index of [1, 7, -1])
      expect(systemPrefixMarkers([system(index)], pieces, pieces, 'You are a bot.')).toEqual([]);
  });
});
