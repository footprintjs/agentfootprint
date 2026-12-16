import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';

import { Agent, defineTool } from '../src/index.js';
import { openRecording, recordRun } from '../src/observe.js';
import { mock } from '../src/providers.js';
import {
  withInitialArgumentConstraint,
  type InitialArgumentMembershipAdmission,
} from '../src/doors/security.js';

const identity = { principal: 'reader', conversationId: 'selection' };
const values = Array.from({ length: 2_000 }, (_, i) => String(i).padStart(160, '0'));
const sourceId = 'published-values';

function deferred() {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

type Fault =
  | 'none'
  | 'missing'
  | 'malformed'
  | 'long-revision'
  | 'getter'
  | 'proxy'
  | 'null-prototype'
  | 'list-and-member'
  | 'negative-no-ack'
  | 'no-ack'
  | 'wrong-ack'
  | 'changed-revision'
  | 'retired'
  | 'denied'
  | 'masked'
  | 'huge-value'
  | 'negative'
  | 'two-calls';
async function run(fault: Fault, reactMode: 'classic' | 'dynamic-grouped' = 'classic') {
  const negative = fault === 'negative' || fault === 'negative-no-ack';
  const checked = fault === 'huge-value' ? 'x'.repeat(4093) : negative ? 'missing' : values[0]!;
  const args = { table: checked, region: 'west', fields: ['count'] };
  const plan = (table: string) => ({
    toolCalls: [{ id: 'same', name: 'read_rows', args: { ...args, table } }],
  });
  const gate = deferred();
  const readStarted = deferred();
  const members = new Set(values);
  let getterReads = 0;
  let proxyDescriptorReads = 0;
  const reads: unknown[] = [];
  const acks: { row: InitialArgumentMembershipAdmission; digest: string }[] = [];
  const entries: unknown[] = [];
  const pending = fault === 'changed-revision' || fault === 'retired';
  let revision = 'r1';
  let active = true;
  const tool = defineTool({
    name: 'read_rows',
    description: 'Read the selected rows.',
    inputSchema: {
      type: 'object',
      properties: {
        table: { type: 'string' },
        region: { type: 'string' },
        fields: { type: 'array' },
      },
    },
    capabilities: ['user_data'],
    execute(input) {
      entries.push(input);
      if (fault === 'two-calls') {
        revision = 'r2';
        members.delete(checked);
      }
      return 'done';
    },
  });
  const enrolled = withInitialArgumentConstraint(tool, {
    sourceId,
    argument: 'table',
    selectors: ['region'],
    additionalArguments: 'declared',
    async membership(input) {
      reads.push(input);
      const result = { revision, member: members.has(input.value) };
      if (pending) {
        readStarted.release();
        await gate.wait;
      }
      if (fault === 'missing') return undefined;
      if (fault === 'malformed') return { revision, member: 'yes' } as never;
      if (fault === 'getter')
        return {
          revision,
          get member() {
            getterReads++;
            return true;
          },
        };
      if (fault === 'proxy')
        return new Proxy(result, {
          getOwnPropertyDescriptor(target, key) {
            proxyDescriptorReads++;
            return Reflect.getOwnPropertyDescriptor(target, key);
          },
        });
      if (fault === 'null-prototype')
        return Object.assign(Object.create(null), result) as typeof result;
      if (fault === 'list-and-member') return { ...result, allowed: values };
      if (fault === 'long-revision') return { revision: 'r'.repeat(257), member: true };
      return result;
    },
    admit(row, digest, effectiveArgs) {
      expect(row.identity).toEqual(identity);
      expect(row.selectors).toEqual({ region: 'west' });
      expect(effectiveArgs?.fields).toEqual(['count']);
      expect(Object.isFrozen(row)).toBe(true);
      expect(createHash('sha256').update(JSON.stringify(row)).digest('hex')).toBe(digest);
      if (
        !active ||
        revision !== row.revision ||
        members.has(row.value) !== row.member ||
        fault === 'no-ack' ||
        fault === 'negative-no-ack'
      )
        return undefined;
      if (fault === 'wrong-ack') return 'other';
      acks.push({ row, digest });
      return digest;
    },
  });
  const agent = Agent.create({
    reactMode,
    model: 'mock',
    provider: mock({
      replies: [
        plan(checked),
        ...(fault === 'two-calls' ? [plan(checked)] : []),
        { content: 'Finished.' },
      ],
    }),
    ...(fault === 'masked' && { redact: { keys: ['initialArgumentAdmission'] } }),
    permissionChecker: {
      name: 'policy',
      governs: ['user_data'],
      check(request) {
        if (request.capability === 'user_data' && fault === 'denied') return { result: 'deny' };
        return { result: 'allow' };
      },
    },
  })
    .tool(enrolled)
    .build();
  const recorder = recordRun(agent);
  const running = agent.run({ message: 'Read.', identity });
  if (pending) {
    await readStarted.wait;
    if (fault === 'retired') active = false;
    else revision = 'changed';
    gate.release();
  }
  await running;
  const live = recorder.toRecording();
  recorder.stop();
  const saved = openRecording(JSON.parse(JSON.stringify(live)));
  const field = live.snapshot?.sharedState?.initialArgumentAdmission;
  expect(saved.snapshot?.sharedState?.initialArgumentAdmission).toEqual(field);
  expect(JSON.stringify(saved)).not.toContain(values.at(-1)!);
  const rows = (field as { rows: Record<string, unknown>[] } | undefined)?.rows ?? [];
  expect(getterReads).toBe(0);
  return { reads, acks, entries, rows, checked, proxyDescriptorReads };
}

it.each(['classic', 'dynamic-grouped'] as const)(
  'records true and false at the exact occurrence in %s',
  async (mode) => {
    const { checked, rows, acks, entries, reads } = await run('two-calls', mode);
    expect(reads).toEqual(
      Array(2).fill({ identity, selectors: { region: 'west' }, value: checked }),
    );
    expect(entries).toEqual([{ table: checked, region: 'west', fields: ['count'] }]);
    expect(acks).toHaveLength(2);
    expect(rows).toHaveLength(2);
    for (let i = 0; i < 2; i++) {
      const { row, digest } = acks[i]!;
      expect(rows[i]).toMatchObject({
        runId: row.runId,
        runtimeStageId: row.runtimeStageId,
        callOccurrenceKey: row.callOccurrenceKey,
        status: i === 0 ? 'admitted' : 'refused',
        ...(i === 1 && { reason: 'not-in-set' }),
        argument: 'table',
        value: checked,
        member: i === 0,
        revision: i === 0 ? 'r1' : 'r2',
        sourceId,
        digest,
      });
      expect(row).not.toHaveProperty('allowed');
      expect(rows[i]).not.toHaveProperty('allowed');
    }
    expect(rows[0]!.callOccurrenceKey).not.toEqual(rows[1]!.callOccurrenceKey);
  },
);

it.each([
  ['missing', 'source-unavailable', 1],
  ['malformed', 'source-unavailable', 1],
  ['getter', 'source-unavailable', 1],
  ['list-and-member', 'source-unavailable', 1],
  ['negative-no-ack', 'ack-missing', 1],
  ['long-revision', 'source-unavailable', 1],
  ['changed-revision', 'ack-missing', 1],
  ['retired', 'ack-missing', 1],
  ['no-ack', 'ack-missing', 1],
  ['wrong-ack', 'ack-missing', 1],
  ['denied', 'permission', 0],
  ['huge-value', 'invalid-arguments', 0],
] as const)('withholds a decision when %s', async (fault, reason, reads) => {
  const outcome = await run(fault);
  expect(outcome.reads).toHaveLength(reads);
  expect(outcome.entries).toEqual([]);
  expect(outcome.acks).toEqual([]);
  expect(outcome.rows).toHaveLength(1);
  expect(outcome.rows[0]).toMatchObject({ status: 'refused', reason });
  expect(outcome.rows[0]).not.toHaveProperty('member');
  expect(outcome.rows[0]).not.toHaveProperty('digest');
});

it.each(['classic', 'dynamic-grouped'] as const)(
  'accepts own-data decisions and refuses Proxy replies in %s',
  async (mode) => {
    const ordinary = await run('null-prototype', mode);
    expect(ordinary.reads).toHaveLength(1);
    expect(ordinary.acks).toHaveLength(1);
    expect(ordinary.entries).toHaveLength(1);
    expect(ordinary.rows).toMatchObject([{ status: 'admitted', member: true, revision: 'r1' }]);

    const proxied = await run('proxy', mode);
    expect(proxied.reads).toHaveLength(1);
    expect({
      descriptors: proxied.proxyDescriptorReads,
      acknowledgements: proxied.acks,
      toolEntries: proxied.entries,
    }).toEqual({ descriptors: 0, acknowledgements: [], toolEntries: [] });
    expect(proxied.rows).toMatchObject([{ status: 'refused', reason: 'source-unavailable' }]);
    expect(proxied.rows[0]).not.toHaveProperty('member');
    expect(proxied.rows[0]?.revision).toBeUndefined();
    expect(proxied.rows[0]).not.toHaveProperty('digest');
  },
);

it('withholds redacted admission', async () => {
  const outcome = await run('masked');
  expect(outcome.acks).toEqual([]);
  expect(outcome.entries).toEqual([]);
  expect(outcome.rows).toEqual([]);
});
