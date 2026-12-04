/** Check an external work item before dispatching a tool that wants its ticket. */
import { Agent, defineTool, inMemoryArtifacts, type LLMProvider, type PointerLiveness } from '../../src/index.js';
import { mock } from '../../src/providers.js';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'artifacts/pointer-liveness', title: 'Check an external resource generation',
  group: 'artifacts', description: 'Use a host liveness check when a tool consumes a pointer ticket.',
  defaultInput: 'Read this work item.', providerSlots: ['default'], tags: ['artifacts','tools'],
};

export async function run(input: string, provider?: LLMProvider): Promise<string> {
  const scope = { conversationId: 'demo' };
  const store = inMemoryArtifacts();
  // #region pointer
  const inventory = new Map([['work-item/42/v3', 'item 42']]);
  const pointerLiveness: PointerLiveness = ({ scope: requested, pointer }) => {
    if (requested.conversationId !== 'demo') return { state: 'unknown' };
    return inventory.has(pointer.resourceId)
      ? { state: 'live', resourceId: pointer.resourceId }
      : { state: 'stale' };
  };
  const { meta: ticket } = await store.put(scope, {
    kind: 'work/item', mediaType: 'text/plain', data: 'work-item/42/v3',
    pointer: { version: 1, resourceId: 'work-item/42/v3' },
  });
  // #endregion pointer
  const use = defineTool({ name: 'read_item', description:'Read a work item by ticket.',
    inputSchema:{type:'object',properties:{item:{type:'string'}},required:['item']},
    wants:{item:'work/item'}, execute: async args => inventory.get(String(args.item)) ?? 'Item unavailable.' });
  const agent = Agent.create({model:'mock',artifacts:{store,pointerLiveness},provider:provider ?? mock({replies:[
    {content:'',toolCalls:[{id:'c',name:'read_item',args:{item:ticket.ref}}]},'Read the work item.'
  ]})}).tool(use).build();
  const result=await agent.run({message:input,identity:scope});
  return typeof result==='string'?result:'Waiting for input.';
}
if(isCliEntry(import.meta.url)) run(meta.defaultInput ?? '').then(printResult).catch(err=>{console.error(err);process.exitCode=1;});
