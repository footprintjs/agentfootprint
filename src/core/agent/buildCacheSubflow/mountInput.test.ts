/**
 * `toolSourcesOf` — where each served tool came from, judged by its bytes.
 * A tool is part of the stable prefix only when its name AND description
 * equal what built it: a re-described tool (a step banner, the per-turn
 * skill catalog, a provider shadowing a registry name) is `other`.
 */
import { describe, expect, it } from 'vitest';
import type { Injection } from '../../../injection-engine/types.js';
import type { LLMToolSchema } from '../../../provider-contract/types.js';
import { systemSourcesOf, toolSourcesOf } from './mountInput.js';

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

describe('systemSourcesOf', () => {
  const active = [
    { id: 'triage', flavor: 'skill', inject: {} },
    { id: 'clock', flavor: 'instructions', inject: {} },
  ] as unknown as Injection[];

  it('unit: the base, then each piece under the injection its record names — in join order', () => {
    expect(
      systemSourcesOf(
        [
          { source: 'base', rawContent: 'You are a bot.' },
          { source: 'skill', sourceId: 'triage', rawContent: 'Triage body.' },
          { source: 'instructions', sourceId: 'clock', rawContent: '09:41' },
        ],
        active,
      ),
    ).toEqual([
      { channel: 'base' },
      { channel: 'injection', id: 'triage', flavor: 'skill' },
      { channel: 'injection', id: 'clock', flavor: 'instructions' },
    ]);
  });

  it('scenario: a piece with no text is not on the wire, so it is not a position', () => {
    expect(
      systemSourcesOf(
        [
          { source: 'base', rawContent: '' },
          { source: 'skill', sourceId: 'triage' },
          { source: 'instructions', sourceId: 'clock', rawContent: '09:41' },
        ],
        active,
      ),
    ).toEqual([{ channel: 'injection', id: 'clock', flavor: 'instructions' }]);
  });

  it('scenario: a retained body of a skill no longer active, or a piece naming nothing, is `other`', () => {
    expect(
      systemSourcesOf(
        [
          { source: 'skill', sourceId: 'gone', rawContent: 'Old body.' },
          { source: 'memory', rawContent: 'A recalled line.' },
        ],
        active,
      ),
    ).toEqual([{ channel: 'other' }, { channel: 'other' }]);
  });

  it('scenario: the run’s appended text is base text with a name — `other`, never the base', () => {
    expect(
      systemSourcesOf(
        [
          { source: 'base', rawContent: 'You are a bot.' },
          { source: 'base', sourceId: 'appendedInstructions', rawContent: 'Viewer: page 3.' },
        ],
        active,
      ),
    ).toEqual([{ channel: 'base' }, { channel: 'other' }]);
  });

  it('security: an injection whose id equals the appended piece’s name does not claim it', () => {
    const clash = [
      { id: 'appendedInstructions', flavor: 'instructions', inject: {} },
    ] as unknown as Injection[];
    expect(
      systemSourcesOf(
        [{ source: 'base', sourceId: 'appendedInstructions', rawContent: 'Viewer: page 3.' }],
        clash,
      ),
    ).toEqual([{ channel: 'other' }]);
  });

  it('boundary: no pieces classify nothing', () => {
    expect(systemSourcesOf([], active)).toEqual([]);
  });
});
