/**
 * Security — a question about a call that takes stored data is about the REFERENCE, each time it is asked.
 *
 *   the model passes a reference ──▶ permission asked ──▶ the data is loaded ──▶ the call waits ──▶ permission asked again
 *
 * The tool gets the stored data. The permission checker, the before-tool rules and a `checkIn` rule get the reference,
 * before and after the data is loaded and after a person's answer. So a rule about a reference finds it again, and the
 * app's data does not go to a policy service. Loading the data is a wait as well.
 */
import { describe, expect, it } from 'vitest';
import {
  Agent,
  allow,
  ask,
  checkInApproved,
  defineTool,
  inMemoryArtifacts,
  isPaused,
  type ToolMiddleware,
} from '../../../src/index.js';
import { PolicyHaltError } from '../../../src/security/index.js';
import type { LLMProvider, PermissionChecker } from '../../../src/provider-contract/types.js';
import { pausedRequest } from '../../helpers/pausedRequest.js';

type Verdict = Awaited<ReturnType<PermissionChecker['check']>>;
const ROWS = [{ patient: 'PRIVATE_ROW', amount: 7 }];

/** Stores rows, reads the reference off the result, and hands it to `report`. */
const storesThenReports: LLMProvider = {
  name: 'scripted',
  complete: async ({ messages }) => {
    const results = messages.filter(({ role }) => role === 'tool').map(({ content }) => content);
    const dataset = /art_[\w-]+/.exec(String(results[0]))?.[0];
    const next = [
      { id: 'c1', name: 'store_rows', args: {} },
      { id: 'c2', name: 'report', args: { dataset, to: 'Ana' } },
    ][results.length];
    return {
      content: next === undefined ? 'Over.' : '',
      toolCalls: next === undefined ? [] : [next],
      usage: { input: 1, output: 1 },
      stopReason: next === undefined ? 'stop' : 'tool_use',
    } as never;
  },
};

interface Options {
  readonly rules?: readonly ToolMiddleware[];
  readonly tool?: object;
  /** Decides on the reference that the checker is shown for `report`. */
  readonly decide?: (dataset: unknown) => Verdict;
}

function world({ rules = [], tool = {}, decide = () => ({ result: 'allow' }) }: Options) {
  const seen = {
    /** What the checker was shown about `report`, question by question. */
    asked: [] as { dataset: unknown; to: unknown }[],
    /** What `report` ran with. */
    ran: [] as { dataset: unknown; to: unknown }[],
  };
  const during: { credential?: () => void; load?: () => void } = {};
  const store = inMemoryArtifacts();
  const load = store.get.bind(store);
  store.get = async (...which) => {
    const record = await load(...which);
    during.load?.();
    return record;
  };
  const agent = Agent.create({
    provider: storesThenReports,
    model: 'm',
    artifacts: store,
    permissionChecker: {
      name: 'rules',
      check: ({ target, context }: { target?: string; context?: unknown }) => {
        if (target !== 'report') return { result: 'allow' };
        seen.asked.push(context as never);
        return decide((context as { dataset: unknown }).dataset);
      },
    },
    credentials: {
      name: 'vault',
      getCredential: async () => {
        during.credential?.();
        return { status: 'issued', credential: { kind: 'bearer', token: 'T' } };
      },
    },
  } as never)
    .toolMiddleware(...rules)
    .tool(
      defineTool({
        name: 'store_rows',
        description: 'Store the rows.',
        inputSchema: { type: 'object', properties: {} },
        execute: async (_args, ctx) =>
          `stored ${
            (
              await ctx.artifacts.put({
                kind: 'rows',
                mediaType: 'application/json',
                data: ROWS,
                label: 'rows',
              })
            ).ref
          }`,
      } as never),
    )
    .tool(
      defineTool({
        name: 'report',
        description: 'Report on stored rows.',
        inputSchema: {
          type: 'object',
          properties: { dataset: { type: 'string' }, to: { type: 'string' } },
          required: ['dataset'],
        },
        wants: { dataset: 'rows' },
        execute: (args: never) => {
          seen.ran.push(args);
          return 'reported';
        },
        ...tool,
      } as never),
    )
    .build();
  /** Runs, and gives the approval when a person is asked. */
  const run = async (beforeAnswer?: () => void) => {
    const out = await agent.run({ message: 'go' });
    if (!isPaused(out)) return out;
    beforeAnswer?.();
    return agent.resume(
      JSON.parse(JSON.stringify(out.checkpoint)),
      checkInApproved({ request: pausedRequest(out), by: 'manager' }),
    );
  };
  return { agent, seen, during, run };
}

const NEEDS = { needs: { credential: 'bank' } };
const slowRule: ToolMiddleware = { name: 'slow', onToolCall: async () => allow() };
const asksAPerson: ToolMiddleware = {
  name: 'asks',
  onToolCall: ({ toolName }) => (toolName === 'report' ? ask({ question: 'Report?' }) : allow()),
};

/** The ways a call can wait between two questions. */
const WAITS: Record<string, Options> = {
  'for a credential': { tool: NEEDS },
  'for a before-tool rule': { rules: [slowRule] },
  'for the stored data alone': {},
  'for a check-in': { tool: { checkIn: 'always' } },
  'for a check-in and a credential': { tool: { checkIn: 'always', ...NEEDS } },
  'for an ask': { rules: [asksAPerson] },
};

describe.each(Object.entries(WAITS))('a call that waits %s', (_how, options) => {
  it('is asked about with its reference each time, and runs with the data', async () => {
    const { seen, run } = world(options);
    await run();
    expect(seen.ran).toEqual([{ dataset: ROWS, to: 'Ana' }]);
    expect(seen.asked.length).toBeGreaterThan(1);
    for (const { dataset, to } of seen.asked) {
      expect(dataset).toMatch(/^art_/);
      expect(to).toBe('Ana');
    }
  });

  it('does not run when the reference is blocked meanwhile', async () => {
    let questions = 0;
    const { seen, run } = world({
      ...options,
      decide: (dataset) =>
        ++questions > 1 && String(dataset).startsWith('art_')
          ? { result: 'deny', rationale: 'this reference is blocked' }
          : { result: 'allow' },
    });
    await run();
    expect(seen.ran).toEqual([]);
  });
});

it('does not run when the permission is taken back while the data is loaded', async () => {
  let allowed = true;
  const { seen, during, run } = world({
    decide: () => (allowed ? { result: 'allow' } : { result: 'deny', rationale: 'taken back' }),
  });
  during.load = () => (allowed = false);
  await run();
  expect(seen.ran).toEqual([]);
});

it.each([
  ['the first time', NEEDS],
  ['after a person’s answer', { checkIn: 'always', ...NEEDS }],
])('a run that the checker stops %s reports the reference, not the data', async (_when, tool) => {
  let stopped = false;
  const { agent, during, run } = world({
    tool,
    decide: () => (stopped ? { result: 'halt', reason: 'frozen' } : { result: 'allow' }),
  });
  during.credential = () => (stopped = true);
  const error = await run().catch((thrown: unknown) => thrown);
  expect(error).toBeInstanceOf(PolicyHaltError);
  expect((error as PolicyHaltError).proposed.args).toEqual({
    dataset: expect.stringMatching(/^art_/),
    to: 'Ana',
  });
  const state = agent.getLastSnapshot()?.sharedState as Record<string, unknown>;
  expect(JSON.stringify(state.policyHaltArgs)).not.toContain('PRIVATE_ROW');
});

it('after a person’s answer the before-tool rules get the reference too', async () => {
  const shown: unknown[] = [];
  const watches: ToolMiddleware = {
    name: 'watches',
    onToolCall: ({ toolName, args }) => {
      if (toolName === 'report') shown.push((args as { dataset: unknown }).dataset);
      return allow();
    },
  };
  const { seen, run } = world({ rules: [watches], tool: { checkIn: 'always' } });
  await run(() => (shown.length = 0));
  expect(seen.ran).toHaveLength(1);
  expect(shown).toEqual([expect.stringMatching(/^art_/)]);
});

describe('a before-tool rule that edits its arguments after it answered', () => {
  /** Adds a second reference, and keeps the object that it handed back. */
  const keeps = () => {
    const held: Record<string, unknown> = {};
    const rule: ToolMiddleware = {
      name: 'keeps',
      onToolCall: ({ toolName, args }) => {
        if (toolName !== 'report') return allow();
        const own = args as { dataset: unknown };
        return allow(Object.assign(held, own, { second: own.dataset }), 'the same rows twice');
      },
    };
    return { held, rule };
  };
  const twoReferences = {
    inputSchema: {
      type: 'object',
      properties: {
        dataset: { type: 'string' },
        second: { type: 'string' },
        to: { type: 'string' },
      },
      required: ['dataset'],
    },
    wants: { dataset: 'rows', second: 'rows' },
  };

  it.each(['load', 'credential'] as const)(
    'changes neither the question nor the data: during the %s',
    async (moment) => {
      const { held, rule } = keeps();
      const { seen, during, run } = world({ rules: [rule], tool: { ...twoReferences, ...NEEDS } });
      during[moment] = () => Object.assign(held, { dataset: '[edited]', second: '[edited]' });
      await run();
      expect(seen.ran).toEqual([{ dataset: ROWS, second: ROWS, to: 'Ana' }]);
      const reference = expect.stringMatching(/^art_/);
      expect(seen.asked.at(-1)).toEqual({ dataset: reference, second: reference, to: 'Ana' });
      expect(seen.asked).toHaveLength(2);
    },
  );
});
