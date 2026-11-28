import { describe, expect, it } from 'vitest';
import { Agent, defineTool } from '../../index.js';
import { defineSkill, skillGraph } from '../../doors/context.js';
import {
  auditExport,
  packRecording,
  recordRun,
  unpackRecording,
  verifyAuditBundle,
} from '../../doors/observe.js';
import { mock } from '../../doors/providers.js';
import type { AgentfootprintEventMap } from '../../events/registry.js';

const selected = 'ok';
const control = 'partial';
const selectedPlaceholder = '[REDACTED]';

type Evaluation = AgentfootprintEventMap['agentfootprint.context.evaluated']['payload'];
type Move = NonNullable<Evaluation['cursorMove']>;
type Redact = NonNullable<Parameters<typeof Agent.create>[0]['redact']>;

const skill = (id: string) => defineSkill({ id, description: id, body: 'Fixture ' + id });

function guardMove(payload: unknown): Move[] {
  const move = (payload as Evaluation).cursorMove;
  return move?.guard ? [move] : [];
}

async function recordGuardRun(redact?: Redact, splitResults = false) {
  const a = skill('a');
  const b = skill('b');
  const c = skill('c');
  const graph = skillGraph()
    .entry(a)
    .route(a, c, {
      onToolReturn: 'probe',
      guard: { userMessage: { eq: 'denied' }, fixtureControl: { ne: 0 } },
    })
    .route(a, b, {
      onToolReturn: splitResults ? 'followup' : 'probe',
      guard: { userMessage: { ne: 'error' }, fixtureControl: { ne: 0 } },
    })
    .build();

  const provider = mock({
    replies: [
      {
        toolCalls: [
          { id: 'fixture-call', name: 'probe', args: {} },
          ...(splitResults ? [{ id: 'fixture-followup', name: 'followup', args: {} }] : []),
        ],
      },
      { content: 'done' },
    ],
  });
  const prompts: (string | undefined)[] = [];
  let dispatches = 0;
  const execute = () => {
    dispatches++;
    return JSON.stringify({ fixtureControl: control });
  };
  const agent = Agent.create({
    provider: {
      ...provider,
      async complete(request) {
        prompts.push(request.systemPrompt);
        return provider.complete(request);
      },
    },
    model: 'mock',
    maxIterations: 4,
    ...(redact && { redact }),
  })
    .tool(
      defineTool({
        name: 'probe',
        description: 'Synthetic probe',
        execute,
      }),
    )
    .tool(
      defineTool({
        name: 'followup',
        description: 'Independent synthetic result',
        execute,
      }),
    )
    .skillGraph(graph)
    .build();

  const audit = auditExport({ agent: 'synthetic-guard-probe' });
  const stopAudit = agent.enable.observability({ strategy: audit });
  const recording = recordRun(agent);
  const live: Move[] = [];
  const off = agent.on('agentfootprint.context.evaluated', ({ payload }) => {
    live.push(...guardMove(payload));
  });
  try {
    await agent.run({ message: selected });
  } finally {
    off();
    stopAudit();
    recording.stop();
  }

  expect(dispatches).toBe(splitResults ? 2 : 1);
  expect(prompts.at(-1)).toContain('Fixture b');
  expect(prompts.at(-1)).not.toContain('Fixture c');
  const bundle = JSON.parse(JSON.stringify(audit.bundle())) as ReturnType<typeof audit.bundle>;
  expect(verifyAuditBundle(bundle).valid).toBe(true);
  const audited = bundle.records.flatMap((row) =>
    row.eventType === 'agentfootprint.context.evaluated' ? guardMove(row.payload) : [],
  );
  const captured = recording.toRecording();
  const plain = unpackRecording(JSON.parse(JSON.stringify(captured)));
  const packed = unpackRecording(JSON.parse(JSON.stringify(packRecording(captured))));
  const saved = [plain, packed].map(({ events }) =>
    events.flatMap((row) =>
      row.type === 'agentfootprint.context.evaluated' ? guardMove(row.payload) : [],
    ),
  );
  return [live, audited, ...saved];
}

describe('public skill guard evidence', () => {
  it.each([
    ['no policy', undefined, [selected, control]],
    ['an unrelated key', { keys: ['unrelated'] }, [selected, control]],
    // The native rule also keeps the result carrier out under these two policies.
    ['the guard key', { keys: ['userMessage'] }, [selectedPlaceholder, selectedPlaceholder]],
    [
      'a pattern covering the guard key',
      { patterns: [/^userMessage$/] },
      [selectedPlaceholder, selectedPlaceholder],
    ],
    ['the tool result field name', { keys: ['fixtureControl'] }, [selected, selectedPlaceholder]],
    ['the whole result', { keys: ['result'] }, [selected, selectedPlaceholder]],
    [
      'a pattern covering the whole result',
      { patterns: [/^result$/] },
      [selected, selectedPlaceholder],
    ],
    ['the native batch source', { keys: ['toolResults'] }, [selected, selectedPlaceholder]],
    [
      'the native result path',
      { fields: { toolResults: ['0.result'] } },
      [selected, selectedPlaceholder],
    ],
    ['an absent result path', { fields: { toolResults: ['1.result'] } }, [selected, control]],
  ] satisfies [string, Redact | undefined, [string, string]][])(
    'serves the actual summary with %s',
    async (_name, policy, [summary, controlSummary]) => {
      const rows = await recordGuardRun(policy);
      const controlRow = { op: 'ne', value: 0, passed: true, actualSummary: controlSummary };
      for (const surface of rows) {
        expect(surface).toHaveLength(1);
        expect(surface[0]).toMatchObject({
          by: 'route',
          guard: {
            verdict: true,
            conditions: [
              { op: 'ne', value: 'error', passed: true, actualSummary: summary },
              controlRow,
            ],
          },
          guardsClosed: [
            {
              verdict: false,
              conditions: [
                { op: 'eq', value: 'denied', passed: false, actualSummary: summary },
                controlRow,
              ],
            },
          ],
        });
      }
    },
  );
  it('preserves the visible sibling when a batch policy withholds only the refused result', async () => {
    const rows = await recordGuardRun({ fields: { toolResults: ['0.result'] } }, true);
    for (const surface of rows) {
      expect(surface).toHaveLength(1);
      const move = surface[0];
      expect(move?.guard?.conditions.map(({ actualSummary }) => actualSummary)).toEqual([
        selected,
        control,
      ]);
      expect(move?.guardsClosed).toHaveLength(1);
      expect(move?.guardsClosed?.[0]?.conditions.map(({ actualSummary }) => actualSummary)).toEqual(
        [selected, selectedPlaceholder],
      );
    }
  });
});
