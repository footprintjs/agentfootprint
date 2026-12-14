import { expect, it } from 'vitest';
import { Agent, allow, defineTool } from '../../src/index.js';
import { defineInstruction, defineSkill, skillGraph } from '../../src/injection-engine.js';
import { mock } from '../../src/providers.js';

const entry = defineSkill({ id: 'start', description: 'Entry', body: 'Look up.' });
const next = defineSkill({ id: 'next', description: 'Next', body: 'Follow up.' });
const graph = skillGraph().entry(entry).route(entry, next).build();
const effects = [
  { kind: 'require-instruction', instructionId: 'note', deliveryLease: 'next-call' },
  { kind: 'propose-transition', targetSkillId: 'next', reason: 'Follow up.' },
] as const;
const rows = (amount: unknown) => [{ amount }];

it.each([
  ['enforce', 'unhooked', 'bad', 'refused'],
  ['enforce', 'allow', 'bad', 'refused'],
  ['enforce', 'unhooked', 7, 'unchanged'],
  ['enforce', 'rewrite-bad', 7, 'refused'],
  ['enforce', 'rewrite-good', 'bad', 'unchanged'],
  ['enforce', 'allow', 7, 'unchanged'],
  ['warn', 'allow', 'bad', 'unchanged'],
] as const)(
  '%s judges proposals after %s with amount %s',
  async (mode, policy, amount, delivery) => {
    let entered = 0;
    let served = '';
    const builder = Agent.create({
      model: 'fixture',
      checkColumnTypes: mode,
      integrityPosture: 'dev',
      provider: mock({
        respond(request) {
          const last = request.messages.at(-1);
          if (last?.role !== 'tool')
            return { toolCalls: [{ id: 'one', name: 'lookup', args: {} }] };
          served = last.content;
          return 'Done.';
        },
      }),
    })
      .injection(
        defineInstruction({ id: 'note', prompt: 'Next call only.', activeWhen: () => false }),
      )
      .skillGraph(graph)
      .tool(
        defineTool({
          name: 'lookup',
          description: 'Synthetic rows.',
          resultRowsets: [
            { key: 'rows', columns: { amount: 'number' }, source: { kind: 'inline', path: [] } },
          ],
          execute: () => {
            entered++;
            // A malformed proposal should only add a note to a delivered result.
            const proposals =
              policy === 'unhooked' ? [...effects, { ...effects[0], instructionId: '' }] : effects;
            return { content: rows(amount), effects: proposals };
          },
        }),
      );
    if (policy !== 'unhooked')
      builder.toolMiddleware({
        name: 'filter',
        onToolResult: () =>
          policy === 'allow'
            ? allow()
            : allow(rows(policy === 'rewrite-good' ? 7 : 'bad'), 'Substitute.'),
      });
    const agent = builder.build();
    const checked: string[] = [];
    const decisions: string[] = [];
    const active = new Set<string>();
    agent.on('agentfootprint.tools.rowset_checked', ({ payload }) =>
      checked.push(payload.delivery),
    );
    agent.on('agentfootprint.tools.effect', ({ payload }) => decisions.push(payload.outcome));
    agent.on('agentfootprint.context.evaluated', ({ payload }) => {
      for (const id of payload.activeIds) active.add(id);
    });
    await agent.run({ message: 'Check.' });
    const rejected = delivery === 'refused';
    expect(entered).toBe(1);
    expect(checked).toEqual([delivery]);
    expect(served.startsWith('Result rejected:')).toBe(rejected);
    const malformed = policy === 'unhooked' && !rejected;
    expect(served.includes('[tool effect refused:')).toBe(malformed);
    expect(decisions).toEqual(
      rejected ? [] : [...(malformed ? ['refused'] : []), 'accepted', 'accepted'],
    );
    expect(active.has('note')).toBe(!rejected);
    expect(active.has('next')).toBe(!rejected);
  },
);
