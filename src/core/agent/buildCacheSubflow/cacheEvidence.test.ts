import { FlowChartExecutor, type FlowDecisionEvent } from 'footprintjs';
import { expect, it, vi } from 'vitest';
import { BreakpointCacheStrategy, type CacheMarker } from '../../../cache/index.js';
import { Agent } from '../../../index.js';
import { defineFact } from '../../../injection-engine.js';
import { mock } from '../../../llm-providers.js';
import { recordRun } from '../../../observe.js';
import { receiptAt } from '../../../time-travel/index.js';
import { buildCacheSubflow, cacheMountInput } from '../buildCacheSubflow.js';

const cases = [
  ['dynamic', false],
  ['dynamic', true],
  ['dynamic-grouped', false],
  ['dynamic-grouped', true],
] as const;

it.each(cases)(
  'records the %s cache gate and applied markers (disabled: %s)',
  async (reactMode, disabled) => {
    const requests: (readonly CacheMarker[])[] = [];
    const provider = mock({
      respond(request) {
        requests.push(request.cacheMarkers ?? []);
        return 'done';
      },
    });
    const cacheStrategy = new BreakpointCacheStrategy({
      mode: 'breakpoints',
      maxBreakpoints: 1,
      reportsUsage: false,
    });
    const prepare = vi.spyOn(cacheStrategy, 'prepareRequest');
    const agent = Agent.create({
      provider,
      model: 'mock',
      reactMode,
      cacheStrategy,
      ...(disabled && { caching: 'off' as const }),
    })
      .system('stable prompt', { cache: 'always' })
      .fact(
        defineFact({
          id: 'stable-fact',
          data: 'fixture delivery',
          slot: 'messages',
          role: 'assistant',
          cache: 'always',
        }),
      )
      .build();
    const cachePath = reactMode === 'dynamic-grouped' ? 'sf-llm-call/sf-cache' : 'sf-cache';
    const decisions: FlowDecisionEvent[] = [];
    const detach = agent.attach({
      id: 'cache-decision-spy',
      onDecision(event) {
        if (event.traversalContext?.stageId === `${cachePath}/cache-gate`) {
          decisions.push(event);
        }
      },
    });
    const recorder = recordRun(agent, { boundaryDetail: 'full' });
    try {
      expect(await agent.run({ message: 'go' })).toBe('done');
      expect(decisions).toHaveLength(1);
      expect(decisions[0]?.chosen).toBe(
        `${cachePath}/${disabled ? 'SkipCaching' : 'ApplyMarkers'}`,
      );
      if (disabled) {
        expect(decisions[0]?.evidence?.rules.find((rule) => rule.matched)?.label).toContain(
          'kill switch',
        );
      }
      const entries = recorder.boundary
        .getSteps()
        .filter((step) => step.type === 'subflow.entry' && step.localSubflowId === 'sf-cache');
      expect(entries).toHaveLength(1);
      const entry = entries[0]!;
      const projected = {
        cacheHistory: {
          length: 2,
          deliveries: [{ index: 1, injectionId: 'stable-fact', flavor: 'fact' }],
        },
      };
      expect(entry.payload).toMatchObject(projected);
      expect(entry.payload).not.toHaveProperty('history');
      const saved = recorder.toRecording().snapshot!;
      const seed = saved.subflowResults?.[entry.runtimeStageId]?.treeContext?.history[0]?.overwrite;
      expect(seed).toMatchObject(projected);
      expect(seed).not.toHaveProperty('history');

      expect(prepare).toHaveBeenCalledTimes(1);
      const candidates = prepare.mock.calls[0]![1];
      if (disabled) expect(candidates).toEqual([]);
      else expect(candidates.length).toBeGreaterThan(1);
      expect(requests).toEqual([candidates.slice(0, 1)]);
      expect(receiptAt(saved, 1)?.cache).toMatchObject({
        strategy: 'breakpoints',
        markersApplied: candidates.slice(0, 1).map(({ field, boundaryIndex, ttl }) => ({
          field,
          boundaryIndex,
          ttl,
        })),
      });
    } finally {
      recorder.stop();
      detach();
      await agent.shutdown();
    }
  },
);

const seededGateCases = [
  ['default', undefined, [], 'ApplyMarkers', undefined],
  ['low hit rate', 0.1, [], 'SkipCaching', 'hit rate < 30%'],
  ['skill churn', undefined, ['one', 'two', 'three'], 'SkipCaching', 'skill churn'],
] as const;

it.each(seededGateCases)(
  'preserves the native cache result for %s',
  async (_name, recentHitRate, skillHistory, branch, ruleLabel) => {
    const initialContext = cacheMountInput(
      {
        recentHitRate,
        skillHistory,
        systemPromptInjections: [{ source: 'base', rawContent: 'stable prompt' }] as never,
      },
      { maxIterations: 3, systemPromptCachePolicy: 'always' },
    );
    const executor = new FlowChartExecutor(buildCacheSubflow(), { initialContext });
    const decisions: FlowDecisionEvent[] = [];
    executor.attachFlowRecorder({
      id: 'cache-gate-proof',
      onDecision: (event) => decisions.push(event),
    });
    await executor.run();

    expect(decisions).toHaveLength(1);
    expect(decisions[0]?.chosen).toBe(branch);
    const matched = decisions[0]?.evidence?.rules.find((rule) => rule.matched);
    const markers = executor.getSnapshot().sharedState.cacheMarkers;
    if (ruleLabel === undefined) {
      expect(matched).toBeUndefined();
      expect(markers).toMatchObject([{ field: 'system', boundaryIndex: 0 }]);
    } else {
      expect(matched?.label).toContain(ruleLabel);
      expect(markers).toEqual([]);
    }
  },
);
