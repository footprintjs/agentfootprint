import assert from 'node:assert/strict';
import type { RuntimeSnapshot, StageSnapshot } from 'footprintjs/advanced';
import { FlowChartExecutor, flowChart } from 'footprintjs';
import { it } from 'vitest';
import { callTraceTool, traceToolpack } from '../../src/observe.js';

async function traceWithErrorMap(errors: Record<string, unknown>) {
  const chart = flowChart<{ greeting: string; reply: string }>(
    'Seed',
    (scope) => {
      scope.greeting = 'hello';
    },
    'seed',
  )
    .addFunction(
      'Read and write',
      (scope) => {
        scope.reply = scope.greeting;
      },
      'read-write',
    )
    .build();
  const executor = new FlowChartExecutor(chart);
  await executor.run({});
  const snapshot = executor.getSnapshot();
  const stages: Omit<StageSnapshot, 'next'>[] = [];
  let runtimeStageId: string | undefined;
  for (let node = snapshot.executionTree; node !== undefined; node = node.next) {
    const { next: _next, ...stage } = node;
    if (Object.hasOwn(stage.stageReads ?? {}, 'greeting')) {
      runtimeStageId = stage.runtimeStageId;
      stages.push({ ...stage, errors });
    } else {
      stages.push(stage);
    }
  }
  assert(runtimeStageId);
  const list = { ...snapshot, executionTree: stages } as unknown as RuntimeSnapshot;
  const pack = traceToolpack({ snapshot: list });
  return {
    overview: () => callTraceTool(pack, 'run_overview', {}),
    detail: () => callTraceTool(pack, 'trace_node', { runtimeStageId }),
  };
}

it('serves a recorded read and an ordinary list-stage error', async () => {
  const errors = { fixtureFailure: { message: 'scripted ordinary error' } };
  const trace = await traceWithErrorMap(errors);
  errors.fixtureFailure.message = 'later host edit';
  const result = await trace.detail();
  assert.match(result, /read \(1\): greeting/);
  assert.match(result, /fixtureFailure: \{"message":"scripted ordinary error"\}/);
  assert.doesNotMatch(result, /later host edit/);
});

it.each(['entry', 'nested value'] as const)(
  'withholds the whole list with an accessor in a stage error %s and keeps the write',
  async (placement) => {
    let calls = 0;
    const entry = Object.defineProperty({}, 'message', {
      enumerable: true,
      get() {
        calls++;
        return 'not recorded';
      },
    });
    const errors = placement === 'entry' ? entry : { fixtureFailure: entry };
    const trace = await traceWithErrorMap(errors);
    assert.match(await trace.overview(), /execution tree is unavailable/);
    for (let retry = 0; retry < 2; retry++) {
      const result = await trace.detail();
      assert.match(result, /execution tree is unavailable/);
      assert.match(result, /wrote \(1\):/);
      assert.doesNotMatch(result, /read \(1\): greeting|not recorded/);
    }
    assert.equal(calls, 0);
  },
);
