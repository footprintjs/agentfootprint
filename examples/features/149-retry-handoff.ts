/** One host-owned request with two attempts and a saved, authorized source. */
import { subflowCapture } from 'footprintjs/subflow-capture';
import { Agent, defineTool, type Tool } from '../../src/index.js';
import { mock } from '../../src/doors/providers.js';
import { assessAnswer, readArgumentHandoff, recordRun } from '../../src/doors/observe.js';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'features/149-retry-handoff',
  title: 'Check an exact retry and its argument source',
  group: 'features',
  description: 'Follow an authorized argument handoff in the saved recording of a scripted retry.',
  defaultInput: 'Read inventory for atlas.',
  providerSlots: [],
  tags: ['tools', 'assessment', 'recording'],
};

export async function run(message: string): Promise<unknown> {
  const id = 'atlas';
  const proposal = (attempt: string) => ({
    toolCalls: [
      {
        name: 'inventory',
        id: attempt,
        args: {
          id,
          _findings: {
            basis: 'direct',
            from: [{ argument: 'id', source: 'user', quote: message }],
          },
        },
      },
    ],
  });
  // #region retry
  // The host schedules these two scripted attempts for the same request.
  type Address = Parameters<NonNullable<Tool['retryIdentity']>>[0]['callOccurrenceKey'];
  let failed: Address | undefined;
  let current: Address | undefined;
  const inventory = defineTool({
    name: 'inventory',
    description: 'Read inventory',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    retryIdentity({ callOccurrenceKey }) {
      current = callOccurrenceKey;
      return { proposal: 'sample-request', ...(failed && { retries: failed }) };
    },
    execute() {
      if (!failed) {
        failed = current;
        throw new Error('Temporary failure');
      }
      return 'Three disks.';
    },
  });
  // #endregion retry
  // #region handoff
  const agent = Agent.create({
    model: 'mock',
    provider: mock({ replies: [proposal('first'), proposal('retry'), 'Three disks.'] }),
    argumentHandoffs: subflowCapture({ input: true }),
    writeProvenance: 'reads-prefix',
  })
    .tool(inventory)
    .inputsLayer({ argumentSources: true })
    .findings({ argumentSources: true })
    .answerLayer({ standingLine: false })
    .build();
  const recorder = recordRun(agent);
  try {
    await agent.run({ message });
    const saved = JSON.parse(JSON.stringify(recorder.toRecording()));
    const snapshot = saved.snapshot;
    const child = Object.entries(
      snapshot.subflowResults as Record<
        string,
        { inputHandoff?: { child: { address: { logRunId: string; drillPath: string[] } } } }
      >,
    ).find(
      ([mount, result]) =>
        mount.startsWith('sf-inputs#') &&
        result.inputHandoff?.child.address.drillPath.length === 1 &&
        result.inputHandoff.child.address.drillPath[0] === mount,
    )?.[1];
    if (!child?.inputHandoff) throw Error('Missing input handoff');
    const address = child.inputHandoff.child.address;
    // This isolated owner may inspect both scopes in this one local recording.
    const source = readArgumentHandoff(snapshot, {
      address,
      row: 0,
      permit: (scope) =>
        scope.logRunId === snapshot.logAddress.logRunId &&
        (scope.drillPath.length === 0 || scope.drillPath[0] === address.drillPath[0]),
    });
    return { source, reasons: assessAnswer(saved).reasons.map((row) => row.reason) };
  } finally {
    recorder.stop();
  }
  // #endregion handoff
}

if (isCliEntry(import.meta.url))
  run(meta.defaultInput ?? '')
    .then(printResult)
    .catch(console.error);
