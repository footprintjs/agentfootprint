import { describe, expect, it } from 'vitest';
import {
  Agent,
  defineTool,
  deny,
  type ToolResultMiddleware,
  isPaused,
  pauseHere,
  resumeToolResult,
  servedAt,
} from '../../../src/index.js';
import { recordRun } from '../../../src/doors/observe.js';
import { bedrock, mock } from '../../../src/doors/providers.js';
import type { BedrockConverseCommand } from '../../../src/adapters/llm/BedrockProvider/types.js';
import type { LLMMessage } from '../../../src/provider-contract/types.js';
import type { Recording } from '../../../src/recorders/observability/recordRun.js';

class ConverseCommand {
  constructor(readonly input: BedrockConverseCommand) {}
}
class ConverseStreamCommand {
  constructor(readonly input: BedrockConverseCommand) {}
}

const failure = { content: 'View changed.', status: 'failure', effects: [] } as const;
const model = 'us.anthropic.claude-sonnet-4-5-20250929-v1:0';
type Snapshot = NonNullable<ReturnType<Agent['getSnapshot']>>;

// Exercise the real adapter with an offline command sink. The direct and
// paused calls have the same proposal, content, model and tool registration.
async function run(
  reply: unknown,
  {
    direct = false,
    batch = false,
    maxChars,
    useModel = model,
    policy,
  }: {
    direct?: boolean;
    batch?: boolean;
    maxChars?: number;
    useModel?: string;
    policy?: ToolResultMiddleware;
  } = {},
) {
  const sent: BedrockConverseCommand[] = [];
  const client = {
    async send(command: unknown) {
      if (!(command instanceof ConverseCommand)) throw new Error('Expected Converse');
      sent.push(command.input);
      const first = sent.length === 1;
      const ids = batch ? ['first', 'second'] : ['first'];
      const content = first
        ? ids.map((toolUseId) => ({ toolUse: { toolUseId, name: 'read_view', input: {} } }))
        : [{ text: 'Done.' }];
      return {
        output: { message: { role: 'assistant', content } },
        stopReason: first ? 'tool_use' : 'end_turn',
        usage: { inputTokens: 5, outputTokens: 3 },
      };
    },
  };
  let configurations = 0;
  let entries = 0;
  const provider = bedrock({ _client: client, _sdk: { ConverseCommand, ConverseStreamCommand } });
  const builder = Agent.create({ provider: { ...provider, stream: undefined }, model: useModel })
    .system('Read a view.')
    .configure(() => ({ appendedInstructions: 'Initial view ' + ++configurations }))
    .tool(
      defineTool({
        name: 'read_view',
        description: 'Read the page.',
        inputSchema: { type: 'object', properties: {} },
        ...(maxChars !== undefined && { resultCeiling: { maxChars } }),
        execute: () => {
          entries++;
          if (!direct) pauseHere({ view: 'current' });
          return reply;
        },
      }),
    );
  if (policy) builder.toolMiddleware(policy);
  const agent = builder.build();
  const recorder = recordRun(agent);
  try {
    const first = await agent.run({ message: 'Read this view.' });
    expect(isPaused(first)).toBe(!direct);
    if (isPaused(first)) await agent.resume(JSON.parse(JSON.stringify(first.checkpoint)), reply);
    expect(configurations).toBe(1);
    expect(entries).toBe(1);
    expect(sent).toHaveLength(2);
    expect(JSON.stringify(sent[0]!.system)).toContain('Initial view 1');
    expect(sent[1]!.system).toEqual(sent[0]!.system);
    const saved = JSON.parse(JSON.stringify(recorder.toRecording())) as Recording;
    const snapshot = saved.snapshot as Snapshot;
    const history = (snapshot.sharedState.history as LLMMessage[]).filter((m) => m.role === 'tool');
    const ends = saved.events
      .filter((e) => e.type === 'agentfootprint.stream.tool_end')
      .map((e) => e.payload);
    const wire = sent[1]!.messages.flatMap((m) =>
      m.content.flatMap((b) => ('toolResult' in b ? [b.toolResult] : [])),
    );
    const replay = servedAt(snapshot, 2)?.messages.asSent.filter((m) => m.role === 'tool');
    return { history, ends, wire, replay };
  } finally {
    recorder.stop();
  }
}

describe('a page tool resumed with an explicit result', () => {
  it.each([
    ['failure', 'failed'],
    ['denied', 'refused'],
    ['invalid', 'failed'],
    ['partial', undefined],
    ['pending', undefined],
    ['success', undefined],
    ['absent', undefined],
  ] as const)(
    'matches direct %s in saved history, replay and Converse',
    async (status, outcome) => {
      const result = { ...failure, status };
      const direct = await run(result, { direct: true });
      const page = await run(resumeToolResult(result));
      expect(page.wire).toEqual(direct.wire);
      expect(page.wire).toEqual([
        {
          toolUseId: 'first',
          content: [{ text: result.content }],
          ...(outcome && { status: 'error' }),
        },
      ]);
      for (const observed of [page, direct]) {
        expect(observed.ends).toMatchObject([
          { toolCallId: 'first', entered: true, result: result.content, status },
        ]);
        expect(observed.ends[0]).not.toHaveProperty('error');
        expect(observed.history[0]?.outcome).toBe(outcome);
        expect(observed.history[0]?.reportedStatus).toBe(
          status === 'success' || status === 'absent' ? undefined : status,
        );
        expect(observed.replay).toMatchObject([{ toolCallId: 'first', content: result.content }]);
        expect(observed.replay?.[0]?.toolResultStatus).toBe(outcome ? 'error' : undefined);
      }
    },
  );

  it('returns current view fields as data while the original configuration stays in force', async () => {
    const content = { revision: 3, count: 7 };
    const page = await run(resumeToolResult({ status: 'success', content }));
    expect(page.wire).toEqual([
      { toolUseId: 'first', content: [{ text: JSON.stringify(content) }] },
    ]);
    expect(page.ends).toMatchObject([{ status: 'success', result: content }]);
  });

  it('dropping the pause does not manufacture a returned result or a refusal', async () => {
    const agent = Agent.create({
      model: 'mock',
      provider: mock({ replies: [{ toolCalls: [{ id: 'cancel', name: 'read_view', args: {} }] }] }),
    })
      .tool(
        defineTool({
          name: 'read_view',
          description: 'Read the page.',
          inputSchema: { type: 'object', properties: {} },
          execute: () => pauseHere({ view: 'current' }),
        }),
      )
      .build();
    const ends: unknown[] = [];
    agent.on('agentfootprint.stream.tool_end', (event) => ends.push(event.payload));
    expect(isPaused(await agent.run('Read the page.'))).toBe(true);
    expect(await agent.abandonPause()).toMatchObject({ toolName: 'read_view' });
    expect(ends).toEqual([]);
  });

  it('keeps unwrapped strings, JSON and serialized wrappers as ordinary answers', async () => {
    for (const answer of [
      failure,
      JSON.stringify(failure),
      JSON.parse(JSON.stringify(resumeToolResult(failure))),
    ]) {
      const { history, ends, wire } = await run(answer);
      const text = typeof answer === 'string' ? answer : JSON.stringify(answer);
      expect(wire).toEqual([{ toolUseId: 'first', content: [{ text }] }]);
      expect(ends[0]).not.toHaveProperty('status');
      expect(history[0]).not.toHaveProperty('outcome');
      expect(history[0]).not.toHaveProperty('reportedStatus');
    }
  });

  it('keeps the paused call separate from its never-entered sibling', async () => {
    const { history, wire } = await run(resumeToolResult(failure), { batch: true });
    expect(history).toMatchObject([
      { toolCallId: 'first', outcome: 'failed', reportedStatus: 'failure' },
      { toolCallId: 'second', notDispatched: { pausedCall: { toolCallId: 'first' } } },
    ]);
    expect(history[1]).not.toHaveProperty('reportedStatus');
    expect(wire.map((row) => row.status)).toEqual(['error', undefined]);
  });

  it('keeps the recorded failure on a model without the wire flag', async () => {
    const { history, wire } = await run(resumeToolResult(failure), { useModel: 'other-model' });
    expect(history[0]?.outcome).toBe('failed');
    expect(wire[0]).not.toHaveProperty('status');
  });

  it('lets result policy withhold the content without losing the failure', async () => {
    const seen: unknown[] = [];
    const policy: ToolResultMiddleware = {
      name: 'withhold',
      onToolResult({ result }) {
        seen.push(result);
        return deny('Withheld.');
      },
    };
    const page = await run(resumeToolResult(failure), { policy });
    const direct = await run(failure, { direct: true, policy });
    expect(seen).toEqual([failure.content, failure.content]);
    expect(page.wire).toEqual(direct.wire);
    expect(page.wire[0]).toMatchObject({ content: [{ text: 'Withheld.' }], status: 'error' });
    expect(page.history[0]).toMatchObject({ outcome: 'failed', toolResultDisposition: 'withheld' });
    expect(page.replay?.[0]?.content).toBe('Withheld.');
  });

  it('applies the configured tool ceiling to the returned content', async () => {
    const result = { ...failure, status: 'success' } as const;
    const direct = await run(result, { direct: true, maxChars: 4 });
    const page = await run(resumeToolResult(result), { maxChars: 4 });
    expect(page.wire).toEqual(direct.wire);
    expect(page.history[0]).toMatchObject({ outcome: 'failed', reportedStatus: 'invalid' });
    expect(page.ends[0]).toMatchObject({ status: 'invalid' });
    expect(JSON.stringify(page.wire)).not.toContain(result.content);
  });

  it('requires a status, an answer and no proposed effects', () => {
    expect(() => resumeToolResult({ ...failure, status: 'unknown' as never })).toThrow(TypeError);
    expect(() => resumeToolResult({ ...failure, content: undefined })).toThrow(TypeError);
    expect(() => resumeToolResult({ ...failure, effects: [{}] as never })).toThrow(TypeError);
    expect(resumeToolResult({ content: null, status: ' FAILURE ' as never }).status).toBe(
      'failure',
    );
  });
});
