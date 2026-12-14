/** Run offline with npm run example examples/features/compact-read-skill.ts */
import assert from 'node:assert/strict';
import { Agent } from '../../src/index.js';
import { defineSkill } from '../../src/doors/context.js';
import { mock } from '../../src/doors/providers.js';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'features/compact-read-skill',
  title: 'Choose skills by id',
  group: 'features',
  description: 'Compare the read_skill request size before and after a switch between two skills.',
  defaultInput: 'Check shipping and then billing.',
  providerSlots: [],
  tags: ['features', 'skills', 'cache'],
};

async function measure(input: string, compact: boolean) {
  const bytes: number[] = [];
  const picks = ['shipping', 'billing'];
  const provider = mock({
    respond(request) {
      const reader = request.tools?.find((tool) => tool.name === 'read_skill');
      assert.ok(reader);
      bytes.push(new TextEncoder().encode(JSON.stringify(reader)).length);
      const id = picks.shift();
      return id ? { toolCalls: [{ id: 'pick-' + id, name: 'read_skill', args: { id } }] } : 'Done';
    },
  });
  // #region compact
  const agent = Agent.create({
    provider,
    model: 'mock',
    ...(compact && { readSkillDescription: 'compact' as const }),
  })
    .skill(
      defineSkill({
        id: 'shipping',
        description: 'Track a parcel.',
        body: 'Check delivery status.',
      }),
    )
    .skill(
      defineSkill({ id: 'billing', description: 'Check an invoice.', body: 'Check the balance.' }),
    )
    .build();
  await agent.run(input);
  // #endregion compact
  return bytes;
}

export async function run(input: string) {
  const ordinary = await measure(input, false);
  const compact = await measure(input, true);
  assert.equal(compact.length, 3);
  assert.ok(compact.every((size, i) => size < ordinary[i]));
  return { ordinary, compact };
}

if (isCliEntry(import.meta.url)) {
  run(meta.defaultInput ?? '')
    .then(printResult)
    .catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    });
}
