/** A serial Runbook repeats a scoped inner tool and calls an ordinary helper. */
import {
  Agent,
  defineTool,
  inMemoryArtifacts,
  runbookAsTool,
  type ArtifactScope,
} from 'agentfootprint';
import { enrollInnerArtifactStore, type InnerArtifactHostAuthority } from 'agentfootprint/hosting';
import { mock } from 'agentfootprint/providers';
import { flowChart } from 'footprintjs';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'artifacts/scoped-inner-reads',
  title: 'Admit a scoped artifact read inside a tool',
  group: 'artifacts',
  description: 'Read two scoped samples twice with an ordinary Runbook helper in between.',
  defaultInput: 'Compare the lengths of two local samples.',
  providerSlots: [],
  tags: ['artifacts', 'admission', 'composition'],
};

export async function run(input: string): Promise<string> {
  const scope = { tenant: 'fixture', principal: 'reader', conversationId: 'example' };
  const store = inMemoryArtifacts();
  const { meta: first } = await store.put(scope, {
    kind: 'sample/text',
    mediaType: 'text/plain',
    data: 'oak',
  });
  const { meta: second } = await store.put(scope, {
    kind: 'sample/text',
    mediaType: 'text/plain',
    data: 'pine',
  });

  const steps: string[] = [];
  let reads = 0;
  // #region scoped-enrollment
  const inner = defineTool<{ left: string; right: string }, string>({
    name: 'count_samples',
    description: 'Return the character counts of two text samples.',
    inputSchema: {
      type: 'object',
      properties: { left: { type: 'string' }, right: { type: 'string' } },
      required: ['left', 'right'],
    },
    wants: { left: 'sample/text', right: 'sample/text' },
    execute: ({ left, right }) => {
      const counts = `${left.length}:${right.length}`;
      steps.push(counts);
      return counts;
    },
  });
  const helper = defineTool({
    name: 'note_comparison',
    description: 'Record a note between sample comparisons.',
    execute: () => {
      steps.push('note');
      return 'Comparing in reverse order next.';
    },
  });
  const parent = runbookAsTool({
    name: 'compare_samples',
    description: 'Compare the lengths of two local samples in both orders.',
    procedure: (tools) =>
      flowChart(
        'compare-samples',
        async () => {
          await tools.call(
            'count_samples',
            { left: first.ref, right: second.ref },
            { resolveWants: true },
          );
        },
        'first-comparison',
      )
        .addFunction(
          'Add a note',
          async () => {
            await tools.call('note_comparison', {});
          },
          'note',
        )
        .addFunction(
          'Compare in reverse order',
          async () => {
            await tools.call(
              'count_samples',
              { left: second.ref, right: first.ref },
              { resolveWants: true },
            );
          },
          'reverse-comparison',
        )
        .build(),
  });
  const checker: InnerArtifactHostAuthority['checker'] = {
    name: 'sample-policy',
    governs: [],
    check: () => ({ result: 'allow' }),
  };

  const grant = {};
  const ownsScope = (requested: ArtifactScope) =>
    requested.tenant === scope.tenant &&
    requested.principal === scope.principal &&
    requested.conversationId === scope.conversationId;
  enrollInnerArtifactStore(store, {
    checker,
    parent,
    inner,
    generation: (_address, requested, tool) =>
      ownsScope(requested) && tool === inner ? grant : undefined,
    read(requested, ref, _address, admitRead) {
      if (!ownsScope(requested) || (ref !== first.ref && ref !== second.ref))
        return Promise.resolve(null);
      admitRead();
      reads += 1;
      return store.get(requested, ref);
    },
  });

  const agent = Agent.create({
    provider: mock({
      respond: (request) =>
        request.messages.some((message) => message.role === 'tool')
          ? 'Both samples were compared.'
          : { toolCalls: [{ id: 'sample-1', name: parent.schema.name, args: {} }] },
    }),
    model: 'local-example',
    artifacts: { store },
    permissionChecker: checker,
  })
    .tools([parent, inner, helper])
    .build();
  // #endregion scoped-enrollment

  try {
    const answer = await agent.run({ message: input, identity: scope });
    if (typeof answer !== 'string' || steps.join(',') !== '3:4,note,4:3' || reads !== 4) {
      throw new Error(`Unexpected sample run: ${JSON.stringify({ steps, reads })}`);
    }
    return answer;
  } finally {
    await agent.shutdown();
  }
}

if (isCliEntry(import.meta.url))
  run(meta.defaultInput ?? '')
    .then(printResult)
    .catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    });
