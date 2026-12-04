import { flowChart } from 'footprintjs';
import { expect, it, vi } from 'vitest';
import { Agent, flowchartAsTool } from '../../../src/index.js';
import { mock } from '../../../src/doors/providers.js';
import { fixture, identity } from './BedrockProvider.turnCatalog.fixture.js';

const message = 'The catalog request stopped because its provider binding changed.';
const diagnostic = 'Turn resource catalog callable changed';
const cases = [
  { timing: 'unchanged', operations: ['ConverseStream', 'Converse'], toolResult: 'completed' },
  { timing: 'before dispatch', operations: [], toolResult: message },
  { timing: 'after stream', operations: ['ConverseStream'], toolResult: '[bedrock] ' + message },
  { timing: 'at SDK authorization', operations: [], toolResult: '[bedrock] ' + message },
] as const;

function catalogCase({ timing, operations }: (typeof cases)[number]) {
  const replacement = vi.fn();
  const child = fixture(() => {
    if (timing === 'after stream') child.provider.complete = replacement;
  });
  const agent = child.agent();
  if (timing === 'before dispatch') {
    const caching = child.provider.promptCaching;
    if (typeof caching !== 'function') throw new Error('Missing Bedrock cache declaration');
    child.provider.promptCaching = (selectedModel) => {
      const declared = caching(selectedModel);
      if (child.port.capture.mock.calls.length > 0) child.provider.complete = replacement;
      return declared;
    };
  }
  if (timing === 'at SDK authorization') {
    child.port.canServe = () => {
      child.provider.complete = replacement;
      return true;
    };
  }
  return {
    agent,
    checkDispatch() {
      expect(child.commands.map((command) => command.name)).toEqual(operations);
      expect(replacement).not.toHaveBeenCalled();
      expect(child.port.capture).toHaveBeenCalledTimes(1);
    },
  };
}

it.each(cases)('serves the outer provider an accurate tool result: $timing', async (scenario) => {
  const child = catalogCase(scenario);
  const chart = flowChart('Prepare catalog', () => undefined, 'prepare')
    .addSubFlowChartNext('inner-catalog', child.agent.getSpec(), 'Read catalog', {
      inputMapper: () => ({ message: 'Read the catalog', identity }),
    })
    .build();
  const tool = flowchartAsTool({
    name: 'catalog_report',
    description: 'Read catalog',
    flowchart: chart,
    resultMapper: () => 'completed',
  });
  const toolMessages: string[] = [];
  const outer = Agent.create({
    model: 'mock',
    provider: mock({
      respond(request) {
        const result = request.messages.find((entry) => entry.role === 'tool');
        if (!result) return { toolCalls: [{ id: 'report', name: 'catalog_report', args: {} }] };
        toolMessages.push(result.content);
        return 'done';
      },
    }),
  })
    .tool(tool)
    .build();
  try {
    expect(await outer.run('Request a catalog report')).toMatch(/^done/);
    expect(toolMessages).toEqual([scenario.toolResult]);
    child.checkDispatch();
  } finally {
    await outer.shutdown();
    await child.agent.shutdown();
  }
});

it.each(cases)('keeps the original cause available to a direct host: $timing', async (scenario) => {
  const child = catalogCase(scenario);
  try {
    const run = child.agent.run({ message: 'Read the catalog', identity });
    if (scenario.timing === 'unchanged') {
      expect(await run).toBe('done');
    } else {
      const error: unknown = await run.catch((cause: unknown) => cause);
      expect(error).toBeInstanceOf(Error);
      if (!(error instanceof Error)) throw new Error('Missing host failure');
      expect(error.message).toContain(message);
      const causes: Error[] = [];
      for (let current: unknown = error; current instanceof Error; current = current.cause)
        causes.push(current);
      expect(causes.at(-1)?.message).toBe(diagnostic);
    }
    child.checkDispatch();
  } finally {
    await child.agent.shutdown();
  }
});
