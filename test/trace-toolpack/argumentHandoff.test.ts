import { it, expect } from 'vitest';
import { subflowCapture } from 'footprintjs/subflow-capture';
import { Agent, defineTool } from '../../src/index.js';
import { mock } from '../../src/llm-providers.js';
import { recordRun, readArgumentHandoff } from '../../src/observe.js';

const message = 'Read the disks for atlas.';
async function fixture(user = false, capture = true) {
  const agent = Agent.create({
    model: 'mock',
    reactMode: 'dynamic',
    ...(capture && { argumentHandoffs: subflowCapture({ input: true }) }),
    writeProvenance: 'reads-prefix',
    provider: mock({
      chunkDelayMs: 0,
      replies: [
        { toolCalls: [{ id: 'first', name: 'find', args: {} }] },
        {
          toolCalls: [
            {
              id: 'check1',
              name: 'lookup',
              args: {
                vm: 'atlas',
                _findings: {
                  basis: 'direct',
                  from: [
                    user
                      ? { argument: 'vm', source: 'user', quote: message }
                      : { argument: 'vm', source: 'result', id: 'first' },
                  ],
                },
              },
            },
          ],
        },
        'done',
      ],
    }),
  })
    .tool(defineTool({ name: 'find', description: 'Find', execute: () => 'atlas' }))
    .tool(
      defineTool({
        name: 'lookup',
        description: 'Read disks',
        inputSchema: { type: 'object', properties: { vm: { type: 'string' } }, required: ['vm'] },
        askOrAssume: { vm: { ask: 'Which VM?' } },
        execute: () => 'ok',
      }),
    )
    .inputsLayer({ argumentSources: true })
    .findings({ argumentSources: true })
    .build();
  const recorder = recordRun(agent);
  try {
    await agent.run({ message });
    return JSON.parse(JSON.stringify(recorder.toRecording())).snapshot;
  } finally {
    recorder.stop();
  }
}
function coordinate(snapshot: Awaited<ReturnType<typeof fixture>>) {
  const id = Object.keys(snapshot.subflowResults).find(
    (k) =>
      k.startsWith('sf-inputs#') &&
      snapshot.subflowResults[k].treeContext.history[3].overwrite.argumentRows.length,
  )!;
  return {
    address: { logRunId: snapshot.logAddress.logRunId, drillPath: [id] },
    row: 0,
    permit: () => true,
  };
}

it.each([false, true])(
  'reads an exact checked source at the native handoff (user %s)',
  async (user) => {
    const snapshot = await fixture(user);
    const options = coordinate(snapshot);
    const result = readArgumentHandoff(snapshot, options);
    expect(result).toMatchObject({
      status: 'witnessed',
      source: user ? 'user' : 'result',
      input: { address: { drillPath: [] }, key: 'history', element: user ? 0 : 2 },
      output: { address: options.address, commitIdx: 3, key: 'argumentRows', element: 0 },
    });
    expect(JSON.stringify(result)).not.toContain('atlas');
  },
);

it.each([1, 2, 3, 4])(
  'refuses either scope on initial access and on withdrawal %i',
  async (stop) => {
    const snapshot = await fixture();
    let calls = 0;
    const result = readArgumentHandoff(snapshot, {
      ...coordinate(snapshot),
      permit: () => ++calls !== stop,
    });
    expect(result).toEqual({ status: 'unknown', reason: 'not-permitted' });
  },
);

it.each([
  'other-mount',
  'missing',
  'shifted',
  'parent',
  'partial',
  'wrong-key',
  'changed-source',
  'changed-argument',
  'changed-row',
  'missing-serve',
  'accessor',
])('refuses %s evidence', async (mode) => {
  const snapshot = await fixture();
  const options = coordinate(snapshot);
  const child = snapshot.subflowResults[options.address.drillPath[0]];
  const link = child.inputHandoff;
  const body = child.treeContext.history;
  const request = snapshot.commitLog.find(
    (c: { stageId: string; overwrite: { llmLatestToolCalls?: { id: string }[] } }) =>
      c.stageId === 'call-llm' && c.overwrite.llmLatestToolCalls?.[0]?.id === 'check1',
  );
  if (mode === 'other-mount') options.address.drillPath[0] = 'sf-inputs';
  if (mode === 'missing') delete child.inputHandoff;
  if (mode === 'shifted') link.parent.beforeCommitIdx++;
  if (mode === 'parent') link.parent.address.logRunId = 'other';
  if (mode === 'partial') link.status = 'partial';
  if (mode === 'wrong-key')
    link.writes.find((w: { path: string }) => w.path === 'calls').reads = [];
  if (mode === 'changed-source') body[0].overwrite.sourceInputs.history[2].content = 'different';
  if (mode === 'changed-argument') body[0].overwrite.calls[0].args.vm = 'other';
  if (mode === 'changed-row') body[3].overwrite.argumentRows[0].callOccurrenceKey[0]++;
  if (mode === 'missing-serve') delete request.overwrite.sourceLinkServedRows;
  let touched = false;
  if (mode === 'accessor')
    Object.defineProperty(child, 'inputHandoff', {
      get() {
        touched = true;
      },
    });
  expect(readArgumentHandoff(snapshot, options).status).toBe('unknown');
  expect(touched).toBe(false);
});

it('keeps the default recorder closed', async () => {
  const snapshot = await fixture(false, false);
  expect(readArgumentHandoff(snapshot, coordinate(snapshot))).toEqual({
    status: 'unknown',
    reason: 'scope-boundary',
  });
});

it('runs the public retry and handoff example', async () => {
  const { run, meta } = await import('../../examples/features/149-retry-handoff.js');
  const result = await run(meta.defaultInput ?? '');
  expect(result).toMatchObject({
    source: { status: 'witnessed', source: 'user' },
    reasons: expect.not.arrayContaining(['call-not-completed']),
  });
});
