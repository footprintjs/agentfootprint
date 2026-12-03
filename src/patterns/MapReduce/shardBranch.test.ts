import { expect, it, vi } from 'vitest';
import { LLMCall, mapReduce, type LLMProvider } from '../../index.js';
import { recordRun } from '../../doors/observe.js';
import { declareRedaction, redactionDeclaredBy } from '../../redaction/declared.js';

const marker = 'SYNTHETIC-SHARD-MARKER';

it.each([false, true])(
  'preserves the mounted shard path with leaf redaction %s',
  async (redact) => {
    const requests: Parameters<LLMProvider['complete']>[0][] = [];
    const provider: LLMProvider = {
      name: 'shard-fixture',
      async complete(request) {
        requests.push(structuredClone(request));
        const text = request.messages.findLast(({ role }) => role === 'user')?.content ?? '';
        return {
          content: `shard<${String(text)}>`,
          toolCalls: [],
          usage: { input: 1, output: 1 },
          stopReason: 'stop',
        };
      },
    };
    const create = LLMCall.create.bind(LLMCall);
    const wrap = redact
      ? vi.spyOn(LLMCall, 'create').mockImplementation((options) => {
          const builder = create(options);
          const build = builder.build.bind(builder);
          // Test the actual policy adoption chain without adding a public option to mapReduce.
          return Object.assign(builder, {
            build() {
              const leaf = build();
              declareRedaction(leaf, {
                keys: [
                  'shard',
                  'packed',
                  'result',
                  'current',
                  'branchResults',
                  'message',
                  'messages',
                  'content',
                ],
              });
              return leaf;
            },
          });
        })
      : undefined;
    const reducerInputs: [string, string][][] = [];
    let runner: ReturnType<typeof mapReduce>;
    try {
      runner = mapReduce({
        id: 'shard-fixture',
        provider,
        model: 'scripted',
        mapPrompt: 'Keep this exact.',
        temperature: 0,
        maxTokens: 32,
        shardCount: 3,
        split: (input) => input.split('|'),
        reduce: {
          kind: 'fn',
          fn: (results) => {
            reducerInputs.push(Object.entries(results));
            return Object.values(results).join(' + ');
          },
        },
      });
    } finally {
      wrap?.mockRestore();
    }
    expect(redactionDeclaredBy(runner) !== undefined).toBe(redact);
    const recorder = recordRun(runner);
    const identity = { conversationId: 'fixture-conversation', principal: 'fixture-principal' };
    const input = { message: `${marker}|second`, identity };
    expect(await runner.run(input)).toBe(`shard<${marker}> + shard<second> + shard<>`);
    expect(reducerInputs).toEqual([
      [
        ['shard-0', `shard<${marker}>`],
        ['shard-1', 'shard<second>'],
        ['shard-2', 'shard<>'],
      ],
    ]);
    expect(requests).toHaveLength(3);
    expect(requests).toEqual(
      expect.arrayContaining(
        [marker, 'second', ''].map((content) => ({
          systemPrompt: 'Keep this exact.',
          messages: content ? [{ role: 'user', content }] : [],
          model: 'scripted',
          temperature: 0,
          maxTokens: 32,
        })),
      ),
    );
    const recorded = recorder.toRecording().snapshot;
    const snapshot = JSON.parse(JSON.stringify(recorded)) as typeof recorded;
    const parentRun = (snapshot.sharedState as { memberRun: { link: string; identity: unknown } })
      .memberRun;
    expect(parentRun.identity).toEqual(identity);
    for (const [index, input] of [marker, 'second', ''].entries()) {
      const stage = `step-map-reduce/shard-${index}`;
      const child = snapshot.subflowResults?.[stage];
      const history = child?.treeContext.history ?? [];
      expect(history.map(({ stageId }) => stageId)).toEqual([
        stage,
        `${stage}/unpack`,
        `${stage}/inner`,
        `${stage}/inner`,
        `${stage}/return`,
      ]);
      expect(history[0]?.overwrite.parentRun).toBe(redact ? 'REDACTED' : parentRun.link);
      expect(history[1]?.overwrite.memberRun).toMatchObject({ link: parentRun.link, identity });
      expect(history[1]?.overwrite.shard).toBe(redact ? 'REDACTED' : input);
      expect(snapshot.subflowResults?.[`${stage}/inner/sf-llm-call`]?.subflowId).toBe(
        `${stage}/inner/sf-llm-call`,
      );
    }
  },
);
