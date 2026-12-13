import { describe, expect, it } from 'vitest';
import { localizeContextBug, offeredToolCandidates } from '../../src/observe.js';
import { Agent, defineTool } from '../../src/index.js';
import { mock } from '../../src/doors/providers.js';
import type { CapturedEventLike } from '../../src/recorders/observability/recordedManifest.js';
import { mockEmbedder } from '../../src/memory/index.js';
import { plantedScenario, runPlantedScenario } from './plantedFactFixture.js';

describe('first call logical catalog', () => {
  it('uses the real first call and keeps the offered tool separate from an execution', async () => {
    const run = await runPlantedScenario(plantedScenario());
    const first = run.events.find((event) => event.type === 'agentfootprint.stream.llm_start')!;
    const runId = first.meta.runId!;
    expect(runId).toBeTruthy();
    const options = {
      artifacts: { snapshot: run.snapshot, events: run.events, controlDeps: run.controlDeps },
      embedder: mockEmbedder(),
      atStep: first.meta.runtimeStageId,
    };
    const report = await localizeContextBug({ ...options, offeredToolsForRun: runId });
    expect(report.offeredTools).toMatchObject({
      state: 'observed',
      candidates: [{ name: 'lookup_order' }],
    });
    expect(report.suspects.some(({ kind }) => kind === 'tool')).toBe(false);
    const ordinary = await localizeContextBug(options);
    expect(Object.hasOwn(ordinary, 'offeredTools')).toBe(false);
    const crossed = await localizeContextBug({ ...options, offeredToolsForRun: 'other-run' });
    expect(crossed.offeredTools).toEqual({ state: 'unavailable' });
  });

  it('distinguishes empty, withheld, partial and ambiguous evidence', () => {
    const selected = { runId: 'r1', runtimeStageId: 'call#1' };
    const event = {
      type: 'agentfootprint.stream.llm_start',
      meta: selected,
      payload: { toolsCount: 0 },
    };
    expect(offeredToolCandidates([event], selected)).toEqual({ state: 'observed', candidates: [] });
    for (const events of [
      [],
      [event, event],
      [{ ...event, payload: { toolsCount: 1 } }],
      [{ ...event, payload: { toolsCount: 2, tools: [{ name: 'only-one' }] } }],
    ]) {
      expect(offeredToolCandidates(events, selected)).toEqual({ state: 'unavailable' });
    }
  });
});

async function captureFirstOffer(name: string) {
  const events: CapturedEventLike[] = [];
  const tool = defineTool({
    name,
    description: 'Read a synthetic record.',
    inputSchema: { type: 'object' },
    execute: () => {
      throw new Error('Unexpected tool execution');
    },
  });
  const agent = Agent.create({ provider: mock({ reply: 'asked' }), model: 'offline' })
    .system('Inspect the record.')
    .tool(tool)
    .build();
  agent.on('*', (event) => events.push(event));
  await agent.run({ message: 'Inspect' });
  const snapshot = agent.getLastSnapshot();
  const first = events.find((event) => event.type === 'agentfootprint.stream.llm_start');
  if (!snapshot || !first?.meta.runId) throw new Error('Expected a committed first call');
  expect(snapshot.runId).toBe(first.meta.runId);
  return { events, snapshot, atStep: first.meta.runtimeStageId, runId: first.meta.runId };
}

describe('offered tool occurrence binding', () => {
  it('keeps the real same-run menus distinct when two agents share the first step', async () => {
    const a = await captureFirstOffer('inspect_a');
    const b = await captureFirstOffer('inspect_b');
    expect(a.runId).not.toBe(b.runId);
    expect(a.atStep).toBe(b.atStep);
    const events = [...a.events, ...b.events];

    for (const [run, name] of [
      [a, 'inspect_a'],
      [b, 'inspect_b'],
    ] as const) {
      const report = await localizeContextBug({
        artifacts: { snapshot: run.snapshot, events },
        atStep: run.atStep,
        offeredToolsForRun: run.runId,
        embedder: mockEmbedder(),
      });
      expect(report.offeredTools).toMatchObject({ state: 'observed', candidates: [{ name }] });
      expect(
        offeredToolCandidates(events, { runId: run.runId, runtimeStageId: run.atStep }),
      ).toEqual(report.offeredTools);
    }
  });

  it.each(['mixed events', 'only foreign events', 'snapshot without run ID'] as const)(
    'refuses a foreign selected run with %s',
    async (scenario) => {
      const a = await captureFirstOffer('inspect_a');
      const b = await captureFirstOffer('inspect_b');
      expect(a.runId).not.toBe(b.runId);
      expect(a.atStep).toBe(b.atStep);
      const events = scenario === 'only foreign events' ? b.events : [...a.events, ...b.events];
      const snapshot = { ...a.snapshot };
      // Simulate an incomplete recording without weakening the native snapshot type.
      if (scenario === 'snapshot without run ID') {
        Object.defineProperty(snapshot, 'runId', { value: undefined });
        expect(snapshot.runId).toBeUndefined();
      }
      const report = await localizeContextBug({
        artifacts: { snapshot, events },
        atStep: a.atStep,
        offeredToolsForRun: b.runId,
        embedder: mockEmbedder(),
      });
      expect(report.offeredTools).toEqual({ state: 'unavailable' });
    },
  );

  it.each([
    { runId: undefined, runtimeStageId: 'call#1' },
    { runId: '', runtimeStageId: 'call#1' },
    { runId: '  ', runtimeStageId: 'call#1' },
    { runId: 'r1', runtimeStageId: undefined },
    { runId: 'r1', runtimeStageId: '' },
    { runId: 'r1', runtimeStageId: '  ' },
  ])(
    'refuses matching event coordinates when the selection is incomplete or blank: %j',
    (scope) => {
      const event = {
        type: 'agentfootprint.stream.llm_start',
        meta: scope,
        payload: { toolsCount: 0 },
      };
      // Imported JavaScript and older captures can omit required string fields.
      expect(
        offeredToolCandidates(
          [event] as CapturedEventLike[],
          scope as {
            runId: string;
            runtimeStageId: string;
          },
        ),
      ).toEqual({ state: 'unavailable' });
    },
  );
});
