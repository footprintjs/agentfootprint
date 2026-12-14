import { createRecordGraph } from 'foottrace/cause';
import type { RuntimeSnapshot } from 'footprintjs';
import { describe, expect, it, vi } from 'vitest';
import { callTraceTool, traceToolpack } from '../../src/doors/observe.js';
import { projectCauseBasis } from '../../src/trace-toolpack/causeProjection.js';

const address = { logRunId: 'root', drillPath: [] };
const id = createRecordGraph([]).nodeId(address, {
  runtimeStageId: 'run#1',
  key: 'output',
  commitIdx: 1,
});

/** An unrelated oversized operand exhausts normal scope admission. */
function root(properties: PropertyDescriptorMap) {
  const commitLog = ['input', 'output'].map((key, idx) => ({
    idx,
    stageId: 'run',
    runtimeStageId: 'run#' + idx,
    overwrite: { [key]: idx ? 3 : Array(30_000).fill(11) },
    updates: {},
    redactedPaths: [],
    trace: [{ path: key, verb: 'set', readKeys: idx ? ['input'] : [] }],
  }));
  return Object.defineProperties(
    {
      runId: 'root',
      logAddress: address,
      commitLog,
      sharedState: {},
      writeProvenance: 'reads-prefix',
      commitValues: 'full',
      executionTree: {
        id: 'run#1',
        runtimeStageId: 'run#1',
        stageId: 'run',
        logs: {},
        errors: {},
        metrics: {},
        evals: {},
      },
    },
    properties,
  );
}

async function read(properties: PropertyDescriptorMap) {
  const basis = projectCauseBasis(root(properties), new Map());
  if (!basis || basis === 'truncated') throw Error('Unexpected projection refusal');
  return basis.graph.parents(id, { signal: new AbortController().signal });
}

describe('partial reads from oversized snapshots', () => {
  it('keeps a backward link when the exact inventory is genuinely absent', async () => {
    expect(await read({})).toMatchObject({
      edges: [{ attribution: 'per-write', evidence: ['commit:0'] }],
      complete: false,
    });
  });

  it.each([{}, [], null, undefined])('never downgrades a present inventory (%j)', async (value) => {
    expect(await read({ readSources: { value, enumerable: true } })).toMatchObject({
      edges: [],
      complete: false,
      gaps: [{ code: 'node-limit' }],
    });
  });

  it('refuses an accessor without invoking it', async () => {
    const get = vi.fn(() => ({}));
    for (const name of ['readSources', 'recorders', 'sourceLinks', 'captureWitness']) {
      expect(await read({ [name]: { get } })).toMatchObject({
        edges: [],
        complete: false,
        gaps: [{ code: 'node-limit' }],
      });
    }
    expect(
      (await read({ recorders: { value: [Object.defineProperty({}, 'id', { get })] } })).edges,
    ).toEqual([]);
    expect(get).not.toHaveBeenCalled();
  });

  it.each([
    ['ordinary', { recorders: [{ id: 'other' }] }, 1],
    ['policy', { recorders: [{ id: 'agentfootprint.redaction' }] }, 0],
    ['missing recorder ID', { recorders: [{}] }, 0],
    ['bad recorder list', { recorders: null }, 0],
    ['oversized recorder list', { recorders: Array(1025).fill({ id: 'other' }) }, 0],
    ['source inventory', { readSources: {} }, 0],
    ['source links', { sourceLinks: {} }, 0],
    ['capture extent', { captureExtent: {} }, 0],
    ['capture witness', { captureWitness: {} }, 0],
    ['subflows', { subflows: [] }, 0],
  ] as const)('preserves %s boundaries through the public tool', async (_, data, edges) => {
    const snapshot = { ...root({}), ...data } as unknown as RuntimeSnapshot;
    const tools = traceToolpack({ snapshot }, { cause: { includeBackward: true } });
    const response = JSON.parse(await callTraceTool(tools, 'root_cause', { nodeId: id }));
    expect(response.finding.backward.edges).toHaveLength(edges);
    expect(response.finding.confidence).toBe('incomplete');
    expect(response.finding.rootCause).toBeUndefined();
    expect(response.finding.gaps).toContainEqual(expect.objectContaining({ code: 'node-limit' }));
  });
});
