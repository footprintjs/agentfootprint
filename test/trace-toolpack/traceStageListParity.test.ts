import assert from 'node:assert/strict';
import { flowChart, FlowChartExecutor } from 'footprintjs';
import { controlDepRecorder, readStoredCapture } from 'footprintjs/trace';
import { createRecordGraph } from 'foottrace/cause';
import { memorySink } from 'foottrace/write';
import type { RuntimeSnapshot, StageSnapshot } from 'footprintjs/advanced';
import { it } from 'vitest';
import { callTraceTool, openRecording, traceToolpack } from '../../src/observe.js';
import { explainCompletedTurn } from '../../src/trace-toolpack/completedTurnWhy.js';
import { live, owner } from './completedTurnChildFixtures.js';
import fixtures from './fixtures/traceStageListLinked.json';

type StageRow = Omit<StageSnapshot, 'next' | 'children'> & { branches?: StageRow[][] };

function listOf(head: StageSnapshot | undefined): StageRow[] {
  const rows: StageRow[] = [];
  for (let stage = head; stage !== undefined; stage = stage.next) {
    const { next: _next, children, ...fields } = stage;
    rows.push({ ...fields, ...(children === undefined ? {} : { branches: children.map(listOf) }) });
  }
  return rows;
}

function idsOf(rows: StageRow[]): string[] {
  return rows.flatMap((row) => [
    ...(row.runtimeStageId === undefined ? [] : [row.runtimeStageId]),
    ...(row.branches ?? []).flatMap(idsOf),
  ]);
}

function asList(snapshot: RuntimeSnapshot, rows: StageRow[]): RuntimeSnapshot {
  return { ...snapshot, executionTree: rows } as unknown as RuntimeSnapshot;
}

const call = (snapshot: RuntimeSnapshot, tool: string, args: Record<string, unknown> = {}) =>
  callTraceTool(traceToolpack({ snapshot }), tool, args);

it.each(Object.entries(fixtures))(
  'preserves linked and list trace text for %s',
  async (_name, capture) => {
    const linked = capture as unknown as RuntimeSnapshot;
    const rows = listOf(linked.executionTree);
    const listed = asList(linked, rows);
    assert.equal(await call(listed, 'run_overview'), await call(linked, 'run_overview'));
    for (const runtimeStageId of new Set(idsOf(rows))) {
      assert.equal(
        await call(listed, 'trace_node', { runtimeStageId }),
        await call(linked, 'trace_node', { runtimeStageId }),
      );
    }
  },
);

it('opens the exact child list with its own read, seed and missing-occurrence gap', async () => {
  const linked = fixtures.subflow as unknown as RuntimeSnapshot;
  const mount = 'sf-inner#1';
  const runtimeStageId = 'sf-inner/inner-work#2';
  const results = fixtures.subflow.subflowResults;
  const child = results[mount];
  const tree = child.treeContext.stageContexts as StageSnapshot;
  const listed = {
    ...linked,
    subflowResults: {
      ...results,
      [mount]: { ...child, treeContext: { ...child.treeContext, stageContexts: listOf(tree) } },
    },
  } as unknown as RuntimeSnapshot;
  const args = { mount, runtimeStageId };
  const ordinary = await call(linked, 'inspect_subflow', args);
  assert.match(ordinary, /read \(1\): seededKey/);
  assert.equal(await call(listed, 'inspect_subflow', args), ordinary);
  assert.equal(
    await call(listed, 'inspect_subflow', { mount }),
    await call(linked, 'inspect_subflow', { mount }),
  );
  const { [mount]: _exact, ...onlyAlias } = results;
  const missing = { ...listed, subflowResults: onlyAlias } as unknown as RuntimeSnapshot;
  assert.match(
    await call(missing, 'inspect_subflow', args),
    /no subflow result|no inner log|no own log|was not retained/i,
  );
});

it('preserves dependencies and a first occurrence, withholds a late malformed row', async () => {
  const linked = fixtures.sequential as unknown as RuntimeSnapshot;
  const rows = listOf(linked.executionTree);
  const runtimeStageId = 'read-write#1';
  const reading = rows.find((row) => row.runtimeStageId === runtimeStageId);
  assert(reading);
  const listed = asList(linked, rows);
  const args = { runtimeStageId };
  const variable = linked.commitLog?.find((entry) => entry.runtimeStageId === runtimeStageId)
    ?.trace[0]?.path;
  assert(variable);
  for (const [tool, input] of [
    ['trace_slice', args],
    ['backtrack', { variable }],
  ] as const) {
    const response = await call(linked, tool, input);
    assert.match(response, /greeting/);
    assert.equal(await call(listed, tool, input), response);
  }

  const duplicate = asList(linked, [...rows, { ...reading, name: 'Later duplicate' }]);
  assert.equal(await call(duplicate, 'trace_node', args), await call(listed, 'trace_node', args));
  const malformed = asList(linked, [
    ...rows,
    { ...reading, branches: [null] } as unknown as StageRow,
  ]);
  const refusal = await call(malformed, 'trace_node', args);
  assert.match(refusal, /execution tree is unavailable/);
  assert.match(refusal, /wrote \(1\):/);
  assert.doesNotMatch(refusal, /read \(1\): greeting/);
});

it('keeps protected trace output identical for two different concealed recordings', async () => {
  const linked = fixtures.sequential as unknown as RuntimeSnapshot;
  const runtimeStageId = 'read-write#1';
  const rows = listOf(linked.executionTree);
  const conceal = (marker: string) =>
    asList(
      { ...linked, sharedState: { ...linked.sharedState, lastToolResult: marker } },
      rows.map((row) =>
        row.runtimeStageId !== runtimeStageId
          ? row
          : {
              ...row,
              stageReads: { ['read_' + marker]: true },
              undefinedReadKeys: ['undefined_' + marker],
              errors: { ['err_' + marker]: marker },
            },
      ),
    );
  const variable = linked.commitLog?.find((entry) => entry.runtimeStageId === runtimeStageId)
    ?.trace[0]?.path;
  assert(variable);
  const a = conceal('private_marker_A');
  const b = conceal('private_marker_B');
  for (const [tool, args] of [
    ['run_overview', {}],
    ['trace_node', { runtimeStageId }],
    ['trace_slice', { runtimeStageId }],
    ['backtrack', { variable }],
    ['inspect_subflow', { mount: 'absent#1' }],
  ] as const) {
    const first = await call(a, tool, args);
    assert.equal(first, await call(b, tool, args));
    assert.doesNotMatch(first, /private_marker|read \(1\): greeting/);
  }
});

it('reopens a stage with a recorded undefined read, in linked and list form', async () => {
  const baseline = fixtures.sequential as unknown as RuntimeSnapshot;
  const seed = baseline.executionTree;
  const reading = seed?.next;
  assert(seed && reading);
  const runtimeStageId = 'read-write#1';
  const node = {
    ...reading,
    stageReads: { former: undefined, ...reading.stageReads },
    undefinedReadKeys: ['former', 'former'],
  };
  const live = { ...baseline, executionTree: { ...seed, next: node } };
  const written = { snapshot: live, events: [] };
  const reopened = openRecording(JSON.parse(JSON.stringify(written))).snapshot;
  assert(reopened.executionTree?.next);
  assert(!Object.hasOwn(reopened.executionTree.next.stageReads ?? {}, 'former'));
  const listed = asList(reopened, listOf(reopened.executionTree));
  const linkLine = await call(live, 'trace_node', { runtimeStageId });
  assert.match(linkLine, /read \(2\): former, greeting/);
  assert.equal(await call(reopened, 'trace_node', { runtimeStageId }), linkLine);
  assert.equal(await call(listed, 'trace_node', { runtimeStageId }), linkLine);
  const legacy = {
    ...reopened,
    executionTree: {
      ...reopened.executionTree,
      next: { ...reopened.executionTree.next, undefinedReadKeys: undefined },
    },
  };
  assert.equal(
    await call(legacy, 'trace_node', { runtimeStageId }),
    await call(baseline, 'trace_node', { runtimeStageId }),
  );
});

it('counts a recorded undefined name with no remaining read map and bounds the side record', async () => {
  const baseline = fixtures.sequential as unknown as RuntimeSnapshot;
  const runtimeStageId = 'read-write#1';
  const rows = listOf(baseline.executionTree);
  const getter = () => {
    throw Error('A saved read-name accessor must not run.');
  };
  const unusable = Object.defineProperty(['ignore', 'bad'], '1', { get: getter });
  const tooMany = Object.assign(new Array<string>(4097), { 0: 'ignore' });
  const tooLong = ['prefix', 'x'.repeat(128 * 1024), 'suffix'];
  const withNames = (undefinedReadKeys: readonly string[]) =>
    asList(
      baseline,
      rows.map((row) =>
        row.runtimeStageId === runtimeStageId
          ? { ...row, stageReads: undefined, undefinedReadKeys }
          : row,
      ),
    );
  const args = { runtimeStageId };
  assert.match(await call(withNames(['remembered']), 'trace_node', args), /read \(1\): remembered/);
  const unavailable = await call(withNames([]), 'trace_node', args);
  assert.match(unavailable, /no tracked reads recorded/);
  for (const malformed of [unusable, tooMany]) {
    const reply = await call(withNames(malformed), 'trace_node', args);
    assert.match(reply, /recorded read names are incomplete/i);
    assert.doesNotMatch(reply, /no tracked reads recorded|read \(1 known\): ignore/);
  }
  const limited = await call(withNames(tooLong), 'trace_node', args);
  assert.match(limited, /read \(1 known\): prefix/);
  assert.match(limited, /recorded read names are incomplete/i);
  assert.doesNotMatch(limited, /suffix|xxxx/);
});

it.each([
  [4097, false],
  [4097, true],
  [4096, false],
  [0, false],
])(
  'serves %i native missing reads with known=%s after ordinary snapshot JSON reopen',
  async (count, includeKnown) => {
    const chart = flowChart<Record<string, number>>(
      'Seed',
      (scope) => {
        scope.a_greeting = 3;
      },
      'seed',
    )
      .addFunction(
        'Read',
        (scope) => {
          let sum = includeKnown ? scope.a_greeting : 0;
          for (let i = 0; i < count; i++) sum += scope['absent_' + i] ?? 0;
          scope.result = sum;
        },
        'dense-read',
      )
      .build();
    const adapter = memorySink();
    let acknowledgements = 0;
    const executor = new FlowChartExecutor(chart, {
      sink: {
        adapter,
        capture: {
          acknowledge: async (target) => {
            acknowledgements++;
            return { ...target, durability: 'durable' };
          },
        },
      },
      captureCoverage: true,
      readTracking: 'full',
      writeTracking: 'full',
      writeProvenance: 'reads-prefix',
    });
    executor.attachFlowRecorder(controlDepRecorder({ captureCoverage: true }));
    await executor.run();
    const snapshot = executor.getSnapshot();
    const saved = openRecording(JSON.parse(JSON.stringify({ snapshot, events: [] }))).snapshot;
    const stage = saved.executionTree?.next;
    assert(stage?.runtimeStageId && saved.logAddress && saved.runId);
    assert.equal(stage.undefinedReadKeys?.length ?? 0, count);
    assert.deepEqual(Object.keys(stage.stageReads ?? {}), includeKnown ? ['a_greeting'] : []);
    const runtimeStageId = stage.runtimeStageId;
    const commitIdx = saved.commitLog?.findIndex(
      (bundle) => bundle.runtimeStageId === runtimeStageId,
    );
    assert(commitIdx !== undefined && commitIdx >= 0);
    const node = {
      id: createRecordGraph([]).nodeId(saved.logAddress, {
        runtimeStageId,
        commitIdx,
        key: 'result',
      }),
      runId: saved.runId,
      logAddress: saved.logAddress,
    };
    const args = { runtimeStageId };
    const savedDetail = await call(saved, 'trace_node', args);
    const liveDetail = await call(snapshot, 'trace_node', args);
    const incomplete = count > 4096;
    const history = await readStoredCapture(JSON.parse(JSON.stringify(adapter.entries)), {
      runId: saved.runId,
    });
    assert.equal(acknowledgements, incomplete ? 0 : 1);
    if (incomplete) {
      assert.deepEqual(snapshot.sink?.capture, { status: 'unknown', reason: 'evidence-too-large' });
      assert.equal(history.status, 'unknown');
    } else {
      assert.equal(history.status, 'acknowledged');
      assert.equal(history.history?.absent?.length ?? 0, count);
    }
    const listed = asList(saved, listOf(saved.executionTree));
    for (const [tool, input] of [
      ['trace_node', args],
      ['trace_slice', args],
      ['backtrack', { variable: 'result' }],
    ] as const) {
      const reply = await call(saved, tool, input);
      assert.equal(await call(listed, tool, input), reply);
      assert.equal(/recorded read names are incomplete/i.test(reply), incomplete, tool);
      if (incomplete)
        assert.doesNotMatch(reply, /no (tracked reads recorded|per-step read tracking)/);
    }
    if (incomplete) {
      const extra = Number(includeKnown);
      assert.match(savedDetail, new RegExp('read \\(' + (4096 + extra) + ' known\\):'));
      assert.match(savedDetail, /absent_0/);
      assert.match(liveDetail, new RegExp('read \\(' + (count + extra) + ' known\\):'));
      if (includeKnown) assert.match(savedDetail, /a_greeting/);
    } else {
      assert.equal(savedDetail, liveDetail);
      assert.match(savedDetail, count ? /read \(4096\): absent_0/ : /no tracked reads recorded/);
    }
    if (incomplete) {
      const withoutNote = { ...saved, capture: undefined };
      const snapshotCause = JSON.parse(await call(withoutNote, 'root_cause', { nodeId: node.id }));
      assert.equal(snapshotCause.capture.reason, 'missing-attestation');
      assert.match(snapshotCause.interpretation, /recorded read names are incomplete/i);
      const listedCause = JSON.parse(await call(listed, 'root_cause', { nodeId: node.id }));
      assert.equal(listedCause.finding?.confidence ?? listedCause.confidence, 'incomplete');
    }
    for (const view of [snapshot, saved]) {
      const reply = JSON.parse(await call(view, 'root_cause', { nodeId: node.id }));
      assert.equal(reply.capture.status, incomplete ? 'incomplete' : 'admitted');
      if (incomplete) assert.equal(reply.finding?.confidence ?? reply.confidence, 'incomplete');
      assert.equal(/recorded read names are incomplete/i.test(reply.interpretation), incomplete);
      const why = await explainCompletedTurn(owner, node, live(view));
      assert.equal(why.gaps.includes('read-keys-incomplete'), incomplete);
      if (incomplete) assert(why.gaps.includes('cause-incomplete'));
    }
  },
);
