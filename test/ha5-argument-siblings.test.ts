import { flowChart } from 'footprintjs';
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { Agent, allow, defineTool, flowchartAsTool } from '../src/index.js';
import { mock } from '../src/providers.js';
import { openRecording, recordRun } from '../src/observe.js';
import {
  withInitialArgumentConstraint,
  type InitialArgumentAdmission,
} from '../src/doors/security.js';

type Case =
  | 'normal'
  | 'strict'
  | 'unenrolled'
  | 'denied'
  | 'not-in-set'
  | 'no-ack'
  | 'changed'
  | 'selector-object'
  | 'missing-selector'
  | 'unknown-field'
  | 'too-large'
  | 'masked'
  | 'tool-view';
const identity = { principal: 'operator', conversationId: 'siblings' };

async function run(mode: Case, reactMode: 'classic' | 'dynamic-grouped' = 'classic') {
  const args = { table: 'sales', region: 'north', fields: ['count'], conditions: { minimum: 1 } };
  const policy: unknown[] = [];
  const source: unknown[] = [];
  const admissions: InitialArgumentAdmission[] = [];
  const entries: unknown[] = [];
  let finalArgs: Readonly<Record<string, unknown>> | undefined;
  const tool = defineTool({
    name: 'query_rows',
    description: 'Read rows with selected fields.',
    inputSchema: {
      type: 'object',
      properties: {
        table: { type: 'string' },
        region: { type: 'string' },
        fields: { type: 'array', items: { type: 'string' } },
        conditions: { type: 'object' },
      },
    },
    capabilities: ['user_data'],
    execute(received) {
      entries.push(received);
      return 'Read completed.';
    },
  });
  const target =
    mode === 'tool-view'
      ? flowchartAsTool({
          name: tool.schema.name,
          description: tool.schema.description,
          inputSchema: tool.schema.inputSchema,
          redact: { keys: ['region'] },
          flowchart: flowChart(
            'Read',
            () => {
              entries.push('chart entered');
            },
            'read',
          ).build(),
          resultMapper: () => 'Read completed.',
        })
      : tool;
  const guarded = withInitialArgumentConstraint(target, {
    sourceId: 'tables',
    argument: 'table',
    selectors: ['region'],
    ...(mode !== 'strict' && { additionalArguments: 'declared' as const }),
    read(input) {
      source.push(input);
      if (mode === 'changed') args.conditions.minimum++;
      return { revision: 'catalog-revision', allowed: [mode === 'not-in-set' ? 'other' : 'sales'] };
    },
    admit(row, digest, effectiveArgs) {
      admissions.push(row);
      finalArgs = effectiveArgs;
      expect(createHash('sha256').update(JSON.stringify(row)).digest('hex')).toBe(digest);
      if (mode === 'no-ack' && (effectiveArgs?.conditions as { minimum: number }).minimum === 2)
        return undefined;
      return digest;
    },
  });
  const agent = Agent.create({
    reactMode,
    model: 'mock',
    toolArgValidation: ['selector-object', 'missing-selector', 'unknown-field'].includes(mode)
      ? 'off'
      : 'enforce',
    ...(mode === 'masked' && { redact: { keys: ['initialArgumentAdmission'] } }),
    permissionChecker: {
      name: 'scope',
      governs: ['user_data'],
      check(request) {
        if (request.target === 'query_rows') {
          const conditions = request.context?.conditions as { minimum?: number } | undefined;
          policy.push([request.capability, conditions?.minimum]);
          if (mode === 'denied' && request.capability === 'user_data' && conditions?.minimum === 2)
            return { result: 'deny' };
        }
        return { result: 'allow' };
      },
    },
    provider: mock({
      replies: [
        {
          toolCalls: [
            { id: 'first', name: 'query_rows', args: { ...args, conditions: { minimum: 1 } } },
          ],
        },
        { content: 'Finished.' },
      ],
    }),
  })
    .tools([mode === 'unenrolled' ? tool : guarded])
    .toolMiddleware({
      name: 'effective-filter',
      onToolCall() {
        args.conditions.minimum = 2;
        const effective: Record<string, unknown> = { ...args };
        if (mode === 'selector-object') effective.region = { name: 'north' };
        if (mode === 'missing-selector') delete effective.region;
        if (mode === 'unknown-field') effective.extra = 'undeclared';
        if (mode === 'too-large') effective.fields = ['α'.repeat(4096)];
        return allow(effective, 'Use the effective filter.');
      },
    })
    .build();
  const recorder = recordRun(agent);
  expect(await agent.run({ message: 'Read.', identity })).toContain('Finished.');
  const saved = openRecording(JSON.parse(JSON.stringify(recorder.toRecording())));
  recorder.stop();
  const record = saved.snapshot?.sharedState?.initialArgumentAdmission as
    | { rows: Array<Record<string, unknown>> }
    | undefined;
  return { source, admissions, entries, finalArgs, policy, record };
}

it.each(['classic', 'dynamic-grouped'] as const)(
  'keeps ordinary sibling values in %s, with a selector-only source and native recorded admission',
  async (mode) => {
    const ordinary = await run('unenrolled', mode);
    const strict = await run('strict', mode);
    const enrolled = await run('normal', mode);
    const effective = {
      table: 'sales',
      region: 'north',
      fields: ['count'],
      conditions: { minimum: 2 },
    };
    expect(ordinary.entries).toEqual([effective]);
    expect(ordinary.record).toBeUndefined();
    expect(strict.entries).toEqual([]);
    expect(strict.source).toEqual([]);
    expect(strict.record?.rows[0]?.reason).toBe('invalid-arguments');
    expect(enrolled.entries).toEqual([effective]);
    expect(enrolled.finalArgs).toBe(enrolled.entries[0]);
    expect(Object.isFrozen(enrolled.finalArgs)).toBe(true);
    expect(Object.isFrozen(enrolled.finalArgs?.conditions)).toBe(true);
    expect(Object.isFrozen(enrolled.finalArgs?.fields)).toBe(true);
    expect(enrolled.policy).toContainEqual(['user_data', 2]);
    expect(enrolled.source).toEqual([{ identity, selectors: { region: 'north' } }]);
    expect(enrolled.admissions).toHaveLength(1);
    expect(enrolled.admissions[0]).toMatchObject({
      argument: 'table',
      value: 'sales',
      selectors: { region: 'north' },
      revision: 'catalog-revision',
    });
    expect(enrolled.record?.rows).toHaveLength(1);
    expect(enrolled.record?.rows[0]).toMatchObject({
      status: 'admitted',
      value: 'sales',
      revision: 'catalog-revision',
      allowed: ['sales'],
      callOccurrenceKey: enrolled.admissions[0].callOccurrenceKey,
    });
    for (const row of [enrolled.admissions[0], enrolled.record?.rows[0]]) {
      expect(JSON.stringify(row)).not.toMatch(/fields|conditions|minimum/);
    }
  },
);

it.each([
  ['selector-object', 'invalid-arguments', 0, 0],
  ['missing-selector', 'invalid-arguments', 0, 0],
  ['unknown-field', 'invalid-arguments', 0, 0],
  ['too-large', 'invalid-arguments', 0, 0],
  ['denied', 'permission', 0, 0],
  ['not-in-set', 'not-in-set', 1, 0],
  ['changed', 'binding-changed', 1, 0],
  ['no-ack', 'ack-missing', 1, 1],
  ['tool-view', 'record-withheld', 0, 0],
] as const)(
  'refuses %s with the expected source and admission counts',
  async (mode, reason, reads, acks) => {
    const result = await run(mode);
    expect(result.source).toHaveLength(reads);
    expect(result.admissions).toHaveLength(acks);
    expect(result.entries).toEqual([]);
    expect(result.record?.rows[0]).toMatchObject({ status: 'refused', reason });
  },
);

it('withholds the masked admission before acknowledgement and entry', async () => {
  const result = await run('masked');
  expect(result.source).toHaveLength(1);
  expect(result.admissions).toEqual([]);
  expect(result.entries).toEqual([]);
  expect(JSON.stringify(result.record) ?? '').not.toContain('sales');
});
