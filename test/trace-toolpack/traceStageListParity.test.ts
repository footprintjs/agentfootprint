import assert from 'node:assert/strict';
import type { RuntimeSnapshot, StageSnapshot } from 'footprintjs/advanced';
import { it } from 'vitest';
import { callTraceTool, openRecording, traceToolpack } from '../../src/observe.js';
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
  const tooLong = ['x'.repeat(128 * 1024 + 1)];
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
  for (const malformed of [unusable, tooMany, tooLong]) {
    assert.equal(await call(withNames(malformed), 'trace_node', args), unavailable);
  }
});
