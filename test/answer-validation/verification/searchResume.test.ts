import { expect, it } from 'vitest';
import {
  Agent,
  AnswerValidationError,
  absent,
  checkInApproved,
  type DeclaredPeriod,
  coverage,
  defineTool,
  isPaused,
  pauseHere,
  toolFieldVerification,
} from '../../../src/index.js';
import { mock } from '../../../src/providers.js';

const A = { log: ['A'] };
const lookup = { toolCalls: [{ id: 'lookup', name: 'audit', args: A }] };
const ask = { toolCalls: [{ id: 'operator', name: 'ask', args: {} }] };
const both = ['A', 'B'];
const reordered = <T extends object>(value: T) =>
  Object.fromEntries(Object.entries(value).reverse()) as T;
type Saved = {
  toolCallLedger: { calls: { callId: string }[] };
  coverageDeclared: {
    checked: { what: string }[];
    period?: unknown;
    callOccurrenceKey: number[];
  }[];
  history: {
    callOccurrenceKey?: number[];
    role: string;
    content: string;
    toolCalls?: { args: unknown }[];
  }[];
  searchResumePin?: string;
};
interface Case {
  present?: boolean;
  checkIn?: boolean;
  period?: DeclaredPeriod;
  fresh?: boolean;
  after?: boolean;
  denied?: boolean;
  changed?: boolean;
  named?: boolean;
  status?: 'partial' | 'absent' | 'pending';
  wholePass?: boolean;
  absentIn?: string[];
  gap?: boolean;
  wider?: boolean;
  rebuilt?: boolean;
  served?: boolean;
  edit?: (state: Saved) => void;
}

async function check(o: Case) {
  const body = { restarted: o.present ?? false };
  const answer = { content: JSON.stringify(body) };
  const remaining = [...(o.after ? [lookup] : []), answer, answer];
  const events: string[] = [];
  const reads: string[] = [];
  let denied = false;
  const field = {
    key: 'restarted',
    kind: 'boolean',
    from: 'search',
    asked: o.absentIn ? both : o.named ? ['A'] : o.wider ? { log: both } : A,
  } as const;
  const make = (restored: boolean) =>
    Agent.create({
      model: 'offline',
      ...(o.wholePass && { reactMode: 'dynamic-whole-pass' as const }),
      provider: mock({
        thinkingMs: 0,
        chunkDelayMs: 0,
        replies: restored
          ? remaining
          : [...(o.after ? [] : [lookup]), ...(o.checkIn ? [] : [ask]), ...remaining],
      }),
    })
      .tool(
        defineTool({
          name: 'audit',
          description: 'Search the logs',
          ...(o.checkIn && { checkIn: 'always' as const }),
          inputSchema: {
            type: 'object',
            properties: { log: { type: 'array', items: { type: 'string' } } },
          },
          ...(!o.named &&
            !o.absentIn && {
              search: {
                source: {
                  what: restored && o.changed ? 'another service' : 'the logs',
                  said: ['logs'],
                },
                subject: { what: 'restart requests', said: ['restart'] },
                arguments: [{ name: 'log', role: 'population' as const }],
                complete: 'within-arguments' as const,
              },
            }),
          execute: () => {
            events.push('lookup');
            if (o.absentIn) return absent({ what: 'restart requests', checked: o.absentIn });
            if (o.status)
              return { content: coverage(body, { checked: ['A'] }), effects: [], status: o.status };
            if (o.named)
              return coverage(body, { checked: ['A'], ...(o.period && { period: o.period }) });
            return coverage(body, {
              checked: 'declared',
              ...(o.period && { period: o.period }),
              ...(o.gap && { notChecked: ['unread page'] }),
            });
          },
        }),
      )
      .tool(
        defineTool({
          name: 'ask',
          description: 'Ask for confirmation',
          inputSchema: { type: 'object', properties: {} },
          execute: () => {
            events.push('pause');
            pauseHere({ question: 'Proceed?' });
            return '';
          },
        }),
      )
      .outputSchema({ parse: (v) => v })
      .answerVerification({
        ...toolFieldVerification({
          task: 'restarts',
          revision: 'r1',
          source: { mode: 'tool', name: 'audit' },
          ...(o.served && { projection: 'served' as const }),
          fields: [restored && o.rebuilt ? reordered(field) : field],
          allowed: (id) => !denied && (id === undefined || id === 'lookup' || id === 'other'),
          read: (occurrence) => {
            reads.push(occurrence);
            return { occurrence, revision: 'r1', values: o.served ? {} : body };
          },
        }),
        base: {
          id: 'shape',
          version: '1',
          mode: 'enforce',
          validate: () => ({ checks: [{ id: 'object', disposition: 'checked-pass' }] }),
        },
      })
      .build();
  const start = make(false);
  const agent = o.fresh ? make(true) : start;
  try {
    const paused = await start.run('Was a restart requested?');
    if (!isPaused(paused)) throw new Error('Expected an operator question.');
    const checkpoint = o.fresh ? JSON.parse(JSON.stringify(paused.checkpoint)) : paused.checkpoint;
    o.edit?.(checkpoint.sharedState);
    denied = !!o.denied;
    let delivered = false;
    try {
      const out = await agent.resume(
        checkpoint,
        o.checkIn ? checkInApproved({ request: paused.checkIn!, by: 'operator' }) : 'Approved',
      );
      expect(isPaused(out)).toBe(false);
      delivered = true;
    } catch (e) {
      if (!(e instanceof AnswerValidationError)) throw e;
    }
    expect(events).toEqual(
      o.checkIn ? ['lookup'] : o.after ? ['pause', 'lookup'] : ['lookup', 'pause'],
    );
    const row = agent.answerValidation()?.checks.find((c) => c.path === '/restarted');
    if (o.wholePass && delivered) {
      const snapshot = agent.getLastSnapshot()?.sharedState as Saved;
      expect(snapshot.toolCallLedger.calls.map((call) => call.callId)).toEqual(
        o.after ? ['operator', 'lookup'] : ['lookup', 'operator'],
      );
    }
    return { delivered, row, reads, standing: (await agent.assessment())?.standing };
  } finally {
    if (agent !== start) await agent.shutdown();
    await start.shutdown();
  }
}

for (const fresh of [false, true])
  for (const after of [false, true]) {
    it.each([false, true])(
      `verifies %s with fresh agent=${fresh} and lookup after pause=${after}`,
      async (present) => {
        expect(await check({ fresh, after, present })).toMatchObject({
          delivered: true,
          standing: 'known',
          row: { disposition: 'checked-pass' },
        });
      },
    );
  }
it('resumes when the host rebuilds the same request with its keys in another order', async () => {
  expect(await check({ fresh: true, rebuilt: true })).toMatchObject({
    delivered: true,
    standing: 'known',
  });
});
it.each([false, true])('restores a named-place lookup on a new agent for %s', async (present) => {
  expect(await check({ fresh: true, named: true, present })).toMatchObject({
    delivered: true,
    standing: 'known',
  });
});
it.each([
  [{ wider: true }, 'search-narrower'],
  [{ gap: true }, 'search-incomplete'],
] as const)('preserves the reason for %j', async (opts, reason) => {
  expect(await check({ ...opts, fresh: true })).toMatchObject({
    delivered: false,
    row: { reason },
  });
});
it.each([{ denied: true }, { served: true }, { changed: true }, { served: true, after: true }])(
  'never reconstructs unavailable authority for %j',
  async (opts) => {
    expect((await check({ ...opts, fresh: true })).delivered).toBe(false);
  },
);
const edits: Record<string, (s: Saved) => void> = {
  order: (s) => {
    [s.history[1], s.history[2]] = [s.history[2], s.history[1]];
  },
  extraCoverage: (s) => {
    const row = structuredClone(s.coverageDeclared[0]);
    row.callOccurrenceKey[0] ^= 1;
    s.coverageDeclared.push(row);
  },
  extraMessage: (s) => {
    const m = structuredClone(s.history.find((m) => m.role === 'tool')!);
    m.callOccurrenceKey![0] ^= 1;
    s.history.splice(3, 0, m);
  },
  missing: (s) => {
    s.coverageDeclared = [];
  },
  duplicate: (s) => {
    s.coverageDeclared.push(s.coverageDeclared[0]);
  },
  changed: (s) => {
    s.coverageDeclared[0].checked[0].what = 'other';
  },
  time: (s) => {
    s.coverageDeclared[0].period = {};
  },
  occurrence: (s) => {
    s.coverageDeclared[0].callOccurrenceKey[0]++;
  },
  result: (s) => {
    s.history.find((m) => m.role === 'tool')!.content = 'another result';
  },
  args: (s) => {
    s.history
      .find((m) => m.toolCalls)
      ?.toolCalls!.forEach((c) => {
        c.args = { log: ['B'] };
      });
  },
  pin: (s) => {
    delete s.searchResumePin;
  },
};
it.each(Object.keys(edits))('withholds an edited checkpoint (%s)', async (key) => {
  expect((await check({ fresh: true, edit: edits[key] })).delivered).toBe(false);
});

it('does not read an unrelated authorized occurrence substituted in the call ledger', async () => {
  const result = await check({
    fresh: true,
    edit: (s) => {
      s.toolCallLedger.calls[0].callId = 'other';
    },
  });
  expect(result.reads).toEqual([]);
  expect(result.delivered).toBe(false);
});
it.each([true, false])('an approved check-in executes a fresh search for %s', async (present) => {
  expect(await check({ present, fresh: true, checkIn: true })).toMatchObject({
    delivered: true,
    standing: 'known',
  });
});
for (const after of [true, false]) {
  it.each([{ absentIn: ['A'] }, { absentIn: ['A', 'B'] }])(
    `recognizes a recorded absence after pause=${after} (%j)`,
    async ({ absentIn }) => {
      expect(await check({ absentIn, after, fresh: true })).toMatchObject({
        delivered: false,
        row: { reason: 'search-coverage-required' },
      });
    },
  );
}
const queried = { from: '2026-12-15T09:00:00Z', to: '2026-12-15T10:00:00Z' };
const held = { ...queried, from: '2026-12-15T09:30:00Z' };
it.each([true, false])('checks the original held period on resume, named=%s', async (named) => {
  const opts = { fresh: true, named, period: { queried, held } };
  expect(await check({ ...opts, present: true })).toMatchObject({
    delivered: true,
    standing: 'known',
  });
  expect(await check(opts)).toMatchObject({
    delivered: false,
    row: { reason: 'search-incomplete' },
  });
});

it.each([false, true])(
  'requires completed named coverage when the partial search runs after approval=%s',
  async (after) => {
    expect(await check({ fresh: true, after, named: true, status: 'partial' })).toMatchObject({
      delivered: false,
      row: { reason: 'search-incomplete' },
    });
  },
);

it.each([false, true])(
  'rejects a match against declared absence after approval=%s',
  async (after) => {
    expect(
      (await check({ fresh: true, after, named: true, present: true, status: 'absent' })).delivered,
    ).toBe(false);
  },
);
it.each([false, true])('restores a whole-pass search after approval=%s', async (after) => {
  expect((await check({ fresh: true, after, named: true, wholePass: true })).delivered).toBe(true);
});
it('preserves two real calls that repeat an ID across whole passes', async () => {
  const seen: string[][] = [];
  const ran: string[] = [];
  const agent = Agent.create({
    reactMode: 'dynamic-whole-pass',
    model: 'offline',
    provider: mock({
      thinkingMs: 0,
      chunkDelayMs: 0,
      replies: [lookup, lookup, { content: '{"done":true}' }],
    }),
  })
    .tool(
      defineTool({
        name: 'audit',
        description: 'Read a record',
        inputSchema: {
          type: 'object',
          properties: { log: { type: 'array', items: { type: 'string' } } },
        },
        execute: () => {
          ran.push('audit');
          return 'read';
        },
      }),
    )
    .outputSchema({ parse: (value) => value })
    .answerValidation({
      id: 'review',
      version: '1',
      validate: (_value, context) => {
        seen.push(context.toolCalls.calls.map((c) => c.callId));
        return { checks: [{ id: 'reviewed', disposition: 'checked-pass' }] };
      },
    })
    .build();
  try {
    await agent.run('Review both calls');
    expect(ran).toEqual(['audit', 'audit']);
    expect(seen).toEqual([['lookup', 'lookup']]);
    const state = agent.getLastSnapshot()?.sharedState as Saved;
    expect(state.toolCallLedger.calls.map((c) => c.callId)).toEqual(['lookup', 'lookup']);
  } finally {
    await agent.shutdown();
  }
});
