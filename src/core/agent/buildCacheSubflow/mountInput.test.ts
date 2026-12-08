/**
 * `toolSourcesOf` — where each served tool came from, judged by its bytes.
 * A tool is part of the stable prefix only when its name AND description
 * equal what built it: a re-described tool (a step banner, the per-turn
 * skill catalog, a provider shadowing a registry name) is `other`.
 */
import { describe, expect, it } from 'vitest';
import type { Injection } from '../../../injection-engine/types.js';
import type { LLMToolSchema } from '../../../provider-contract/types.js';
import { toolSourcesOf } from './mountInput.js';

const schema = (name: string, description = `the ${name} tool`): LLMToolSchema => ({
  name,
  description,
  inputSchema: { type: 'object', properties: {} },
});
const skill = (id: string, tools: readonly LLMToolSchema[]): Injection =>
  ({
    id,
    flavor: 'skill',
    inject: { tools: tools.map((s) => ({ schema: s })) },
  } as unknown as Injection);

describe('toolSourcesOf', () => {
  it('unit: registry, then a skill’s tool, then an unknown (provider) tool — in wire order', () => {
    const served = [schema('a'), schema('t1'), schema('p')];
    expect(toolSourcesOf(served, [schema('a')], [skill('triage', [schema('t1')])])).toEqual([
      { channel: 'registry' },
      { channel: 'skill', id: 'triage' },
      { channel: 'other' },
    ]);
  });

  it('scenario: a registry name served with another description (banner, shadow) is `other`', () => {
    expect(toolSourcesOf([schema('a', '[step 2 of 3] the a tool')], [schema('a')], [])).toEqual([
      { channel: 'other' },
    ]);
  });

  it('scenario: a skill’s tool re-described on the wire is `other`', () => {
    expect(toolSourcesOf([schema('t1', 'changed')], [], [skill('triage', [schema('t1')])])).toEqual(
      [{ channel: 'other' }],
    );
  });

  it('boundary: an empty wire classifies nothing; an empty registry claims nothing', () => {
    expect(toolSourcesOf([], [schema('a')], [])).toEqual([]);
    expect(toolSourcesOf([schema('a')], [], [])).toEqual([{ channel: 'other' }]);
  });
});
