import assert from 'node:assert/strict';
import { it } from 'vitest';
import { allow, deny } from '../../src/core/agent/middleware/outcomes.js';
import { readDeliveredExecutionClaims } from '../../src/core/agent/assessment/answer/receipt/delivered/read.js';
import { finalNode } from '../../src/core/agent/assessment/answer/receipt/delivered/binding.js';
import {
  issueCompletedTurn,
  readCompletedTurn,
  type CompletedAgentTurn,
} from '../../src/core/agent/turnEvidence/completedTurnHandle.js';
import { memorySessions } from '../../src/hosting/memorySessions.js';
import { standingAgent } from '../../src/hosting/standingAgent.js';
import type { HostedCompletedAgentTurn } from '../../src/hosting/standingAgent/completedTurn.js';
import { Agent, codeRunnerTool, inMemoryArtifacts } from '../../src/index.js';
import { mock } from '../../src/llm-providers.js';
import { inProcessHost } from './testHost.js';

const yes = 'I ran code for this answer.';
const no = 'I did not run code for this answer.';
const earlier = 'I ran code for the previous answer.';
const call = { toolCalls: [{ id: 'fixture-call', name: 'run_code', args: { code: 'inert' } }] };
const request = { sessionId: 'delivered-assertions', headers: { authorization: 'Bearer fixture' } };
const unavailable = { status: 'unavailable' };
const sources = ['live', 'saved'] as const;

async function fixture(
  replies: NonNullable<Parameters<typeof mock>[0]['replies']>,
  options: {
    withheld?: boolean;
    standingLine?: boolean;
    ordinary?: boolean;
    denyOutput?: boolean;
  } = {},
) {
  const host = inProcessHost();
  const offers: HostedCompletedAgentTurn[] = [];
  let calls = 0;
  let allowed = true;
  const builder = Agent.create({
    provider: mock({ replies }),
    model: 'mock',
    commitValues: 'delta',
    artifacts: { store: inMemoryArtifacts(), recordings: true },
    ...(options.withheld && { redact: { keys: ['codeExecutionReceipt'] } }),
  })
    .tool(
      codeRunnerTool({
        runner: {
          id: 'inert',
          start: async () => ({
            id: 'fixture',
            execute: async () => {
              calls++;
              return { ok: true, exitCode: 0, stdout: '', stderr: '' };
            },
            stop: async () => undefined,
          }),
        },
      }),
    )
    .answerLayer({ standingLine: options.standingLine === true });
  if (options.denyOutput) {
    builder.messageMiddleware({
      name: 'fixture-withhold',
      onMessage: ({ phase }) => (phase === 'output' ? deny('Fixture withheld the draft') : allow()),
    });
  }
  const agent = builder.build();
  const door = await standingAgent({
    agent,
    sessions: memorySessions(),
    host,
    identity: {
      verify: async () => {
        if (!allowed) throw Error('revoked fixture grant');
        return { userId: 'fixture-owner' };
      },
    },
    ...(options.ordinary !== true && {
      onCompletedTurn: (turn: HostedCompletedAgentTurn) => {
        offers.push(turn);
      },
    }),
  });
  return {
    agent,
    offers,
    door,
    deliver: () => host.deliver({ ...request, input: 'Check this computation.' }),
    revoke: () => {
      allowed = false;
    },
    calls: () => calls,
  };
}

for (const [executed, answer, outcome, witness] of [
  [true, yes, 'verified', 'dispatcher-exit'],
  [true, no, 'contradicted', 'dispatcher-exit'],
  [false, yes, 'contradicted', 'terminal-none'],
  [false, no, 'verified', 'terminal-none'],
] as const) {
  it(`qualifies ${outcome} with ${witness} for "${answer}"`, async () => {
    const h = await fixture([...(executed ? [call] : []), { content: answer }]);
    try {
      assert.equal((await h.deliver()).output, answer);
      const [offer] = h.offers;
      assert.ok(offer);
      assert.equal(h.calls(), Number(executed));
      const views = [];
      for (const source of sources) {
        const handle = await offer.forRequest(() => request, source);
        const view = await readDeliveredExecutionClaims(h.agent, handle);
        assert.equal(view.status, 'ready');
        assert.equal(view.rows.length, 1);
        const [row] = view.rows;
        assert.ok(row);
        assert.equal(row.outcome, outcome);
        assert.ok('witness' in row);
        assert.equal(row.witness.kind, witness);
        assert.equal(answer.slice(row.span.start, row.span.end), answer);
        assert.equal(row.assessment.logAddress.drillPath.length, 0);
        assert.equal(view.response.logAddress.drillPath.length, 1);
        assert.equal(JSON.stringify(view).includes(answer), false);
        views.push(view);
      }
      assert.deepEqual(views[0], views[1]);
    } finally {
      await h.door.close();
    }
  });
}

it('keeps an authorized prior assertion open and revokes both views with the current grant', async () => {
  const answer = `${yes} ${earlier}`;
  const h = await fixture([call, { content: yes }, call, { content: answer }]);
  try {
    await h.deliver();
    assert.equal((await h.deliver()).output, answer);
    const [before, offer] = h.offers;
    assert.ok(offer && before && before.runId !== offer.runId);
    const handles = await Promise.all(
      sources.map((source) => offer.forRequest(() => request, source)),
    );
    for (const handle of handles) {
      assert.ok(handle);
      const view = await readDeliveredExecutionClaims(h.agent, handle);
      assert.equal(view.status, 'ready');
      assert.deepEqual(
        view.rows.map((row) => [row.ordinal, row.outcome]),
        [
          [0, 'verified'],
          [1, 'open'],
        ],
      );
      const prior = view.rows[1];
      assert.ok(prior);
      assert.equal(answer.slice(prior.span.start, prior.span.end), earlier);
      assert.equal('witness' in prior, false);
    }
    h.revoke();
    for (const handle of handles)
      assert.deepEqual(await readDeliveredExecutionClaims(h.agent, handle), unavailable);
  } finally {
    await h.door.close();
  }
});

it('refuses an edited Final answer and a draft without any delivered execution assertion', async () => {
  const edited = await fixture([{ content: `${yes} ${earlier}` }], { standingLine: true });
  try {
    const result = await edited.deliver();
    assert.equal(typeof result.output, 'string');
    assert.notEqual(result.output, `${yes} ${earlier}`);
    const [offer] = edited.offers;
    assert.ok(offer);
    for (const source of sources)
      assert.deepEqual(
        await readDeliveredExecutionClaims(
          edited.agent,
          await offer.forRequest(() => request, source),
        ),
        unavailable,
      );
  } finally {
    await edited.door.close();
  }
  const undelivered = await fixture([{ content: yes }], { denyOutput: true });
  try {
    const result = await undelivered.deliver();
    assert.ok(result.error);
    assert.equal(result.output, undefined);
    assert.equal(undelivered.offers.length, 0);
    assert.deepEqual(await readDeliveredExecutionClaims(undelivered.agent, undefined), unavailable);
  } finally {
    await undelivered.door.close();
  }
});

it('withholds the projection when receipt policy also masks the recorded delivery', async () => {
  const h = await fixture([call, { content: yes }], { withheld: true });
  try {
    assert.equal((await h.deliver()).output, yes);
    for (const source of sources) {
      const handle = await h.offers[0]?.forRequest(() => request, source);
      assert.ok(handle);
      assert.deepEqual(await readDeliveredExecutionClaims(h.agent, handle), unavailable);
    }
  } finally {
    await h.door.close();
  }
});

it('keeps ordinary hosted recording and delivery without the span capture arm', async () => {
  const h = await fixture([call, { content: yes }], { ordinary: true });
  try {
    assert.equal((await h.deliver()).output, yes);
    const assessment = h.agent.getLastSnapshot()?.sharedState.answerExecutionClaims;
    assert.ok(assessment);
    assert.equal(JSON.stringify(assessment).includes('"span"'), false);
    assert.equal(h.offers.length, 0);
  } finally {
    await h.door.close();
  }
});

type HostFixture = Awaited<ReturnType<typeof fixture>>;
async function heldFixture(h: HostFixture) {
  const [offer] = h.offers;
  assert.ok(offer);
  const read = await readCompletedTurn(h.agent, await offer.forRequest(() => request));
  assert.equal(read.status, 'ready');
  const node = finalNode(read.turn);
  assert.ok(node);
  const root = { logRunId: node.logAddress.logRunId, drillPath: [] };
  return {
    origin: {
      runId: offer.runId,
      engineRunId: read.turn.terminal.meta.sourcePosition!.engineRunId,
      logAddress: root,
      deliveredReply: read.turn.terminal.payload.finalContent,
    },
    turn: read.turn,
  };
}

it('opens on missing or crossed tool evidence and refuses a draft bound to another delivery', async () => {
  const h = await fixture([call, { content: yes }]);
  try {
    await h.deliver();
    const { origin, turn } = await heldFixture(h);
    const handle = (
      events: typeof turn.events,
      deliveredReply = origin.deliveredReply,
    ): CompletedAgentTurn =>
      issueCompletedTurn({
        owner: h.agent,
        allowed: () => true,
        scope: { tenant: undefined, principal: 'fixture-owner', conversation: 'fixture' },
        origin: { ...origin, deliveredReply },
        source: { kind: 'live', recording: { snapshot: turn.snapshot, events } },
      });
    const missing = turn.events.filter((event) => event.type !== 'agentfootprint.stream.tool_end');
    const crossed = turn.events.map((event) =>
      event.type === 'agentfootprint.stream.tool_end'
        ? { ...event, meta: { ...event.meta, runtimeStageId: 'another-stage#1' } }
        : event,
    );
    for (const events of [missing, crossed]) {
      const view = await readDeliveredExecutionClaims(h.agent, handle(events));
      assert.equal(view.status, 'ready');
      assert.deepEqual(
        view.rows.map((row) => row.outcome),
        ['open'],
      );
      assert.equal('witness' in view.rows[0]!, false);
    }
    assert.deepEqual(
      await readDeliveredExecutionClaims(h.agent, handle(turn.events, no)),
      unavailable,
    );
  } finally {
    await h.door.close();
  }
});

it('checks authority again after the final authorized native read', async () => {
  const h = await fixture([call, { content: yes }]);
  try {
    await h.deliver();
    const { origin, turn } = await heldFixture(h);
    let checks = 0;
    const handle = issueCompletedTurn({
      owner: h.agent,
      scope: { tenant: undefined, principal: 'fixture-owner', conversation: 'fixture' },
      origin,
      allowed: () => ++checks < 3,
      source: { kind: 'live', recording: { snapshot: turn.snapshot, events: turn.events } },
    });
    assert.deepEqual(await readDeliveredExecutionClaims(h.agent, handle), unavailable);
    assert.equal(checks, 3);
  } finally {
    await h.door.close();
  }
});

it('keeps authorized text open when the retained terminal receipt is missing', async () => {
  for (const replies of [[call, { content: yes }], [{ content: no }]]) {
    const h = await fixture(replies);
    try {
      await h.deliver();
      const { origin, turn } = await heldFixture(h);
      const live = await h.offers[0]?.forRequest(() => request);
      const admitted = await readDeliveredExecutionClaims(h.agent, live);
      assert.equal(admitted.status, 'ready');
      const [first] = admitted.rows;
      assert.ok(first);
      const log = turn.snapshot?.commitLog;
      assert.ok(Array.isArray(log));
      const commits = log.map((commit, index) => {
        if (index !== first.assessment.commitIndex) return commit;
        const overwrite = { ...commit.overwrite };
        delete overwrite.codeExecutionReceipt;
        return {
          ...commit,
          overwrite,
          trace: commit.trace.filter(
            ({ path }: { path: string }) => path !== 'codeExecutionReceipt',
          ),
        };
      });
      const handle = issueCompletedTurn({
        owner: h.agent,
        allowed: () => true,
        scope: { tenant: undefined, principal: 'fixture-owner', conversation: 'fixture' },
        origin,
        source: {
          kind: 'live',
          recording: { snapshot: { ...turn.snapshot, commitLog: commits }, events: turn.events },
        },
      });
      const result = await readDeliveredExecutionClaims(h.agent, handle);
      assert.equal(result.status, 'ready');
      assert.deepEqual(
        result.rows.map((row) => row.outcome),
        ['open'],
      );
      assert.equal('witness' in result.rows[0]!, false);
    } finally {
      await h.door.close();
    }
  }
});

it('omits an unreadable historical row while keeping a readable current row', async () => {
  const h = await fixture([call, { content: `${yes} ${earlier}` }]);
  try {
    await h.deliver();
    const { origin, turn } = await heldFixture(h);
    const log = turn.snapshot?.commitLog;
    assert.ok(Array.isArray(log));
    const commits = log.map((commit) => {
      const report = commit.overwrite?.answerExecutionClaims;
      if (report?.findings.length !== 2) return commit;
      return {
        ...commit,
        overwrite: {
          ...commit.overwrite,
          answerExecutionClaims: { ...report, findings: [report.findings[0], '[REDACTED]'] },
        },
      };
    });
    const handle = issueCompletedTurn({
      owner: h.agent,
      allowed: () => true,
      scope: { tenant: undefined, principal: 'fixture-owner', conversation: 'fixture' },
      origin,
      source: {
        kind: 'live',
        recording: { snapshot: { ...turn.snapshot, commitLog: commits }, events: turn.events },
      },
    });
    const view = await readDeliveredExecutionClaims(h.agent, handle);
    assert.equal(view.status, 'ready');
    assert.deepEqual(
      view.rows.map((row) => [row.ordinal, row.outcome]),
      [[0, 'verified']],
    );
  } finally {
    await h.door.close();
  }
});
