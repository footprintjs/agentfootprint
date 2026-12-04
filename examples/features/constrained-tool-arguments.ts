import assert from 'node:assert/strict';
import { Agent, defineTool } from '../../src/index.js';
import { mock } from '../../src/doors/providers.js';
import {
  withInitialArgumentConstraint,
  type InitialArgumentAdmission,
  type InitialArgumentMembershipAdmission,
} from '../../src/doors/security.js';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'features/constrained-tool-arguments',
  title: 'Constrain a table while passing a list of columns',
  group: 'features',
  description: 'Resolve a table using a region selector and check the requested columns at entry.',
  defaultInput: null,
  providerSlots: [],
  tags: ['feature', 'security', 'tools'],
};

async function runConstraint(useMembership: boolean): Promise<string> {
  const rows = new Map<string, InitialArgumentAdmission>();
  const catalog = { revision: 'current', tables: ['sales'] };
  const query = defineTool<{ table: string; region: string; columns: string[] }, string>({
    name: 'query_rows',
    description: 'Read columns from a table.',
    inputSchema: {
      type: 'object',
      properties: {
        table: { type: 'string' },
        region: { type: 'string' },
        columns: { type: 'array', items: { type: 'string' } },
      },
      required: ['table', 'region', 'columns'],
    },
    execute: ({ table, columns }) => table + ': ' + columns.join(', '),
  });
  // #region argument-siblings
  const tool = withInitialArgumentConstraint(query, {
    sourceId: 'tables',
    argument: 'table',
    selectors: ['region'],
    additionalArguments: 'declared',
    read({ identity, selectors }) {
      if (identity.principal !== 'reader' || selectors.region !== 'north') return undefined;
      return { revision: catalog.revision, allowed: catalog.tables };
    },
    admit(row, digest, args) {
      if (
        row.identity.principal !== 'reader' ||
        row.selectors.region !== 'north' ||
        row.revision !== catalog.revision ||
        !catalog.tables.includes(row.value) ||
        !Array.isArray(args?.columns) ||
        !args.columns.every((column) => column === 'count')
      )
        return undefined;
      rows.set(digest, row);
      return digest;
    },
  });
  // #endregion argument-siblings
  const tables = new Set(['sales', ...Array.from({ length: 500 }, (_, i) => 'table_' + i)]);
  const membershipRows = new Map<string, InitialArgumentMembershipAdmission>();
  // #region argument-membership
  const membershipTool = withInitialArgumentConstraint(query, {
    sourceId: 'tables',
    argument: 'table',
    selectors: ['region'],
    additionalArguments: 'declared',
    membership({ identity, selectors, value }) {
      if (identity.principal !== 'reader' || selectors.region !== 'north') return undefined;
      return { revision: catalog.revision, member: tables.has(value) };
    },
    admit(row, digest, args) {
      if (
        row.identity.principal !== 'reader' ||
        row.selectors.region !== 'north' ||
        row.revision !== catalog.revision ||
        row.member !== tables.has(row.value) ||
        !Array.isArray(args?.columns) ||
        !args.columns.every((column) => column === 'count')
      )
        return undefined;
      membershipRows.set(digest, row);
      return digest;
    },
  });
  // #endregion argument-membership
  const provider = mock({
    replies: [
      {
        toolCalls: [
          {
            id: 'query',
            name: 'query_rows',
            args: { table: 'sales', region: 'north', columns: ['count'] },
          },
        ],
      },
      { content: 'Query complete.' },
    ],
  });
  const agent = Agent.create({ provider, model: 'mock' })
    .tools([useMembership ? membershipTool : tool])
    .build();
  const result = await agent.run({
    message: 'Read the counts.',
    identity: { conversationId: 'example', principal: 'reader' },
  });
  assert.equal((useMembership ? membershipRows : rows).size, 1);
  assert.equal(result, 'Query complete.');
  return result as string;
}

export async function run(): Promise<string> {
  await runConstraint(false);
  return runConstraint(true);
}

if (isCliEntry(import.meta.url)) {
  run()
    .then(printResult)
    .catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    });
}
