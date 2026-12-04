/** One trusted host admits one scoped read from a composing tool. */
import { Agent, defineTool, inMemoryArtifacts, type ArtifactScope } from 'agentfootprint';
import { enrollInnerArtifactStore, type InnerArtifactHostAuthority } from 'agentfootprint/hosting';
import { mock } from 'agentfootprint/providers';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'artifacts/scoped-inner-reads',
  title: 'Admit a scoped artifact read inside a tool',
  group: 'artifacts',
  description: 'Enroll an artifact store and resolve one synthetic sample inside a composing tool.',
  defaultInput: 'Count the characters in the local sample.',
  providerSlots: [],
  tags: ['artifacts', 'admission', 'composition'],
};

export async function run(input: string): Promise<string> {
  const scope = { tenant: 'fixture', principal: 'reader', conversationId: 'example' };
  const store = inMemoryArtifacts();
  const { meta: sample } = await store.put(scope, {
    kind: 'sample/text',
    mediaType: 'text/plain',
    data: 'sample',
  });

  let counted: number | undefined;
  // #region scoped-enrollment
  const inner = defineTool<{ item: string }, string>({
    name: 'count_sample',
    description: 'Return the number of characters in one text sample.',
    inputSchema: {
      type: 'object',
      properties: { item: { type: 'string' } },
      required: ['item'],
    },
    wants: { item: 'sample/text' },
    execute: ({ item }) => {
      counted = item.length;
      return String(counted);
    },
  });
  const parentName = 'count_current_sample';
  const parent = defineTool({
    name: parentName,
    description: 'Count the characters in the local sample.',
    execute: (_args, ctx) => {
      if (!ctx.tools) throw new Error('Expected the Agent tool dispatcher.');
      return ctx.tools.call('count_sample', { item: sample.ref }, { resolveWants: true });
    },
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
      if (!ownsScope(requested) || ref !== sample.ref) return Promise.resolve(null);
      admitRead();
      return store.get(requested, ref);
    },
  });

  const agent = Agent.create({
    provider: mock({
      respond: (request) =>
        request.messages.some((message) => message.role === 'tool')
          ? 'The sample was counted.'
          : { toolCalls: [{ id: 'sample-1', name: parentName, args: {} }] },
    }),
    model: 'local-example',
    artifacts: { store },
    permissionChecker: checker,
  })
    .tools([parent, inner])
    .build();
  // #endregion scoped-enrollment

  try {
    const answer = await agent.run({ message: input, identity: scope });
    if (typeof answer !== 'string' || counted !== 6) throw new Error('The sample was not read.');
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
