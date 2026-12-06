/**
 * The vocabulary, proven per feature — `conversationRedaction()`
 * (`src/redaction/conversation.ts`).
 *
 * The library's list of names an agent's record carries the conversation
 * under is only worth having if it is complete for the features it claims.
 * Each case below turns ONE feature on, puts a canary in every place that
 * feature moves the conversation (the person's words, the model's words and
 * thinking, tool arguments and results, recalled memory, a person's reply),
 * and runs the agent twice:
 *
 *   - CONTROL, no policy: every canary reaches some record — so the case
 *     really exercises the feature (a canary that never reaches a record
 *     proves nothing under the policy);
 *   - UNDER `conversationRedaction()`: no canary reaches ANY record the run
 *     serves — events, the served snapshot, the recording (packed too), the
 *     narrative, the answer account — and the run's EVENTS are the same events
 *     (a policy keeps values out; it never takes an event away);
 *   - the answer account over the redacted recording is TOLD (no reader of it
 *     read a kept-out value it did not handle: `view.ts` · `keptOutRead`).
 *
 * `CONVERSATION_FEATURES` names these cases; a feature added there needs a
 * case here.
 */
import { describe, expect, it } from 'vitest';
import type { RedactionPolicy } from 'footprintjs';

import {
  Agent,
  absent,
  allow,
  askHuman,
  checkInApproved,
  codeRunnerTool,
  coverage,
  defineRAG,
  defineTool,
  describedResult,
  isInputPause,
  isPaused,
} from '../../src/index.js';
import { defineSkill, skillGraph } from '../../src/injection-engine.js';
import type { LLMProvider, LLMResponse } from '../../src/provider-contract/types.js';
import { mock } from '../../src/doors/providers.js';
import {
  accountForAnswer,
  packRecording,
  recordRun,
  unpackRecording,
} from '../../src/doors/observe.js';
import { conversationRedaction } from '../../src/doors/security.js';
import {
  boundedContentFieldNames,
  boundedContentLeaves,
} from '../../src/adapters/observability/audit.js';
import { keepKnownValues } from '../../src/redaction/knownStrings.js';
import { ALL_EVENT_TYPES } from '../../src/events/registry.js';
import type { AnswerAccount } from '../../src/answer-account/types.js';
import { CONVERSATION_FEATURES } from '../../src/redaction/conversation.js';
import { mockThinkingHandler } from '../../src/thinking/MockThinkingHandler.js';
import { defineMemory, MEMORY_STRATEGIES, MEMORY_TYPES } from '../../src/memory/index.js';
import { InMemoryStore } from '../../src/memory/store/index.js';
import { mockEmbedder } from '../../src/memory/embedding/index.js';
import { indexDocuments } from '../../src/rag/retriever/index.js';
import type { AgentfootprintEvent } from '../../src/events/registry.js';
import { locationsOf, withoutAnswerBoundary } from './fixture.js';
import { pausedRequest } from '../helpers/pausedRequest.js';

type BuiltAgent = ReturnType<ReturnType<typeof Agent.create>['build']>;

/** What one run served, and the canaries it was handed. */
interface Served {
  readonly types: string[];
  readonly artifacts: Record<string, unknown>;
}

/** Every record a run serves, gathered the way a consumer would. */
async function serve(
  agent: BuiltAgent,
  go: (agent: BuiltAgent) => Promise<unknown>,
): Promise<Served> {
  const events: AgentfootprintEvent[] = [];
  agent.on('*', (e) => events.push(e));
  const recorder = recordRun(agent);
  await go(agent);
  const recording = recorder.toRecording();
  return {
    types: events.map((e) => e.type),
    artifacts: {
      events,
      snapshot: agent.getLastSnapshot(),
      recording,
      packed: unpackRecording(packRecording(recording as never)),
      narrative: agent.getLastNarrativeEntries(),
      account: accountForAnswer(recording as never),
    },
  };
}

/** `secret → where it reached`, the answer's one named limit taken out. */
function reached(served: Served, secrets: readonly string[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const secret of secrets) {
    const at = Object.entries(served.artifacts).flatMap(([name, value]) =>
      locationsOf(withoutAnswerBoundary(value), secret).map((path) => `${name}${path.slice(1)}`),
    );
    if (at.length > 0) out[secret] = at;
  }
  return out;
}

/** One feature's case: build the agent (with or without the policy) and drive it. */
interface FeatureCase {
  readonly feature: string;
  readonly canaries: readonly string[];
  readonly build: (redact: RedactionPolicy | undefined) => BuiltAgent;
  readonly drive: (agent: BuiltAgent) => Promise<unknown>;
}

const lookup = (result: () => unknown) =>
  defineTool<{ id: string }, unknown>({
    name: 'lookup',
    description: 'Look a citizen up.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    execute: result,
  });

const create = (provider: LLMProvider, redact: RedactionPolicy | undefined) =>
  Agent.create({ provider, model: 'mock', maxIterations: 6, ...(redact && { redact }) });

const CASES: readonly FeatureCase[] = [
  {
    feature: 'the turn (message, answer, history, streamed tokens)',
    canaries: ['CANARY-TURN-ASK', 'CANARY-TURN-ANSWER'],
    build: (redact) =>
      create(mock({ chunkDelayMs: 0, reply: 'Here: CANARY-TURN-ANSWER' }), redact).build(),
    drive: (agent) => agent.run({ message: 'CANARY-TURN-ASK, please' }),
  },
  {
    feature: 'tools (arguments, results, tool-result rules, a paused call)',
    canaries: ['CANARY-TOOL-ARG', 'CANARY-TOOL-RESULT', 'CANARY-TOOL-RULE', 'CANARY-TOOL-THROW'],
    build: (redact) =>
      create(
        mock({
          chunkDelayMs: 0,
          replies: [
            {
              toolCalls: [
                { id: 'c1', name: 'lookup', args: { id: 'CANARY-TOOL-ARG' } },
                { id: 'c2', name: 'broken', args: { id: 'CANARY-TOOL-ARG' } },
              ],
            },
            { content: 'done' },
          ],
        }),
        redact,
      )
        .tool(lookup(() => ({ rows: ['CANARY-TOOL-RESULT'] })))
        .tool(
          defineTool<{ id: string }, unknown>({
            name: 'broken',
            description: 'Always fails.',
            inputSchema: { type: 'object', properties: { id: { type: 'string' } } },
            execute: ({ id }) => {
              throw new Error(`no citizen ${id} CANARY-TOOL-THROW`);
            },
          }),
        )
        .toolMiddleware({
          name: 'summarize',
          onToolResult: () => allow('summary CANARY-TOOL-RULE', 'summarized'),
        } as never)
        .build(),
    drive: (agent) => agent.run({ message: 'look it up' }),
  },
  {
    feature: 'model thinking',
    canaries: ['CANARY-THINKING'],
    build: (redact) =>
      create(
        {
          name: 'mock',
          thinkingHandler: mockThinkingHandler,
          complete: async (): Promise<LLMResponse> => ({
            content: 'final',
            toolCalls: [],
            usage: { input: 1, output: 1 },
            stopReason: 'end_turn',
            rawThinking: {
              kind: 'anthropic',
              blocks: [{ type: 'thinking', thinking: 'I think CANARY-THINKING' }],
            },
          }),
        } as LLMProvider,
        redact,
      )
        .system('You help.')
        .build(),
    drive: (agent) => agent.run({ message: 'hi' }),
  },
  {
    feature: 'asking a person (askHuman) and resuming',
    canaries: ['CANARY-ASK-ARG', 'CANARY-ASK-QUESTION', 'CANARY-ASK-REPLY'],
    build: (redact) =>
      create(
        mock({
          chunkDelayMs: 0,
          replies: [
            { toolCalls: [{ id: 'p1', name: 'confirm', args: { id: 'CANARY-ASK-ARG' } }] },
            { content: 'confirmed' },
          ],
        }),
        redact,
      )
        .tool(
          defineTool<{ id: string }, string>({
            name: 'confirm',
            description: 'Ask a person to confirm.',
            inputSchema: { type: 'object', properties: { id: { type: 'string' } } },
            execute: ({ id }) => askHuman({ question: `Is ${id} right? CANARY-ASK-QUESTION` }),
          }),
        )
        .build(),
    drive: async (agent) => {
      const outcome = await agent.run({ message: 'confirm it' });
      if (!isPaused(outcome)) throw new Error('the case must pause');
      return agent.resume(outcome.checkpoint, { answer: 'yes, CANARY-ASK-REPLY' });
    },
  },
  {
    // The inputs layer: the model leaves a ruled argument out, the person is
    // asked, and the call runs with their answer — which travels in working
    // state (`argumentResolutions`, `argumentAnswersKept`) and on the call.
    feature: 'the inputs layer (an argument the person is asked for)',
    canaries: ['CANARY-INPUT-SERVICE', 'CANARY-INPUT-ANSWER'],
    build: (redact) =>
      create(
        mock({
          chunkDelayMs: 0,
          replies: [
            {
              toolCalls: [
                { id: 'c1', name: 'search_logs', args: { service: 'CANARY-INPUT-SERVICE' } },
              ],
            },
            { content: 'done' },
          ],
        }),
        redact,
      )
        .tool(
          defineTool<{ service: string; focus: string }, string>({
            name: 'search_logs',
            description: 'Error lines for one service.',
            inputSchema: {
              type: 'object',
              required: ['service', 'focus'],
              properties: { service: { type: 'string' }, focus: { type: 'string' } },
            },
            askOrAssume: { focus: { ask: 'What should the search look for?' } },
            execute: ({ focus }) => `no lines for ${focus}`,
          }),
        )
        .build(),
    drive: async (agent) => {
      const outcome = await agent.run({ message: 'any errors?' });
      if (!isInputPause(outcome)) throw new Error('the case must ask for the argument');
      const field = outcome.awaitingInput.fields[0]!;
      return agent.resume(outcome.checkpoint, {
        requestId: outcome.awaitingInput.requestId,
        values: { [field.id]: 'CANARY-INPUT-ANSWER' },
      });
    },
  },
  {
    feature: 'structured output (schema retries, the output fallback)',
    canaries: ['CANARY-DRAFT'],
    build: (redact) =>
      create(
        mock({
          chunkDelayMs: 0,
          replies: Array.from({ length: 8 }, (_, i) => `draft ${i} CANARY-DRAFT`),
        }),
        redact,
      )
        .outputSchema(
          {
            parse: (value: unknown) => {
              if (typeof value === 'object' && value !== null && 'ok' in value) return value;
              throw new Error('bad shape');
            },
            description: 'an object with ok',
          } as never,
          { retries: 1 } as never,
        )
        .outputFallback({
          fallback: () => {
            throw new Error('no fallback');
          },
          canned: { ok: true },
        } as never)
        .build(),
    drive: async (agent) => {
      await agent.run({ message: 'answer as json' });
      await (agent as unknown as { runTyped(i: unknown): Promise<unknown> }).runTyped({
        message: 'again',
      });
    },
  },
  ...memoryCases(),
  {
    feature: 'the evidence gate (names and numbers)',
    canaries: ['CANARY-GATE-ARG', 'CANARY-GATE-ROW', '987654321'],
    build: (redact) =>
      create(
        mock({
          chunkDelayMs: 0,
          replies: [
            { toolCalls: [{ id: 'c1', name: 'lookup', args: { id: 'CANARY-GATE-ARG' } }] },
            { content: 'The count is 987654321.' },
            { content: 'The count is 987654321, still.' },
          ],
        }),
        redact,
      )
        .tool(lookup(() => ({ rows: ['CANARY-GATE-ROW'] })))
        .namesAndNumbersFromEvidence()
        .build(),
    drive: (agent) => agent.run({ message: 'count them' }),
  },
  {
    // `.answerReview()`: the quoted draft and the facts ride the shared
    // request-only carrier (`evidenceRecovery`) and the served system piece
    // (`rawContent`); the review's own record holds names and counts only.
    feature: 'the answer review (the record’s facts shown before the answer)',
    canaries: ['CANARY-REVIEW-ARG', 'CANARY-REVIEW-DRAFT'],
    build: (redact) =>
      create(
        mock({
          chunkDelayMs: 0,
          replies: [
            { toolCalls: [{ id: 'c1', name: 'lookup', args: { id: 'CANARY-REVIEW-ARG' } }] },
            { content: 'Found CANARY-REVIEW-DRAFT.' },
            { content: 'The lookup came back empty.' },
          ],
        }),
        redact,
      )
        .tool(lookup(() => []))
        .answerReview({ show: 'facts' })
        .build(),
    drive: (agent) => agent.run({ message: 'find them' }),
  },
  {
    // Under `facts-and-claims` the model's own readings (`.findings()`'s
    // `settles` and `line`) are copied into the review's carrier as well.
    feature: 'the answer review (the record’s facts shown before the answer)',
    canaries: ['CANARY-REVIEW-SETTLES', 'CANARY-REVIEW-LINE'],
    build: (redact) =>
      create(
        mock({
          chunkDelayMs: 0,
          replies: [
            {
              toolCalls: [
                { id: 'c1', name: 'lookup', args: { id: 'a', _findings: { basis: 'direct' } } },
              ],
            },
            {
              toolCalls: [
                {
                  id: 'c2',
                  name: 'lookup',
                  args: {
                    id: 'b',
                    _findings: {
                      basis: 'direct',
                      previous: [
                        { toolCallId: 'c1', standing: 'open', settles: 'CANARY-REVIEW-SETTLES' },
                      ],
                    },
                  },
                },
              ],
            },
            {
              toolCalls: [
                {
                  id: 'c3',
                  name: 'lookup',
                  args: {
                    id: 'c',
                    _findings: {
                      basis: 'direct',
                      previous: [
                        { toolCallId: 'c2', standing: 'ruled-out', line: 'CANARY-REVIEW-LINE' },
                      ],
                    },
                  },
                },
              ],
            },
            { content: 'Found them.' },
            { content: 'The lookups came back empty.' },
          ],
        }),
        redact,
      )
        .tool(lookup(() => []))
        .findings()
        .answerReview({ show: 'facts-and-claims' })
        .build(),
    drive: (agent) => agent.run({ message: 'find them' }),
  },
  {
    // A code-running call's program rides `script` rows (`findingsLedger`), the
    // matched block on the answer, and the attached copy on `turn_end.scripts`
    // and in the answer itself.
    feature: 'code in an answer (a script submitted, shown and attached)',
    canaries: ['CANARY-SCRIPT-CODE'],
    build: (redact) =>
      create(
        mock({
          chunkDelayMs: 0,
          replies: [
            {
              toolCalls: [
                { id: 'c1', name: 'run_code', args: { code: 'print("CANARY-SCRIPT-CODE")' } },
              ],
            },
            {
              content: 'It printed the value.\n\n```python\nprint("CANARY-SCRIPT-CODE")\n```',
            },
          ],
        }),
        redact,
      )
        .tool(
          codeRunnerTool({
            runner: {
              id: 'answering',
              start: () =>
                Promise.resolve({
                  id: 's1',
                  execute: () =>
                    Promise.resolve({ ok: true, exitCode: 0, stdout: 'done', stderr: '' }),
                  stop: () => Promise.resolve(),
                }),
            },
          }),
        )
        .namesAndNumbersFromEvidence({ code: 'match' })
        .scriptTravelsWithTheAnswer()
        .answerLayer()
        .build(),
    drive: (agent) => agent.run({ message: 'print it' }),
  },
  {
    // A code-running call that asked a person from INSIDE `execute`: its
    // program, as proposed and as handed to the tool, waits on the pause
    // carrier (`pausedScriptPrograms`) for the row that settles it.
    feature: 'code in an answer — a call paused from inside execute',
    canaries: ['CANARY-SCRIPT-PAUSED'],
    build: (redact) =>
      create(
        mock({
          chunkDelayMs: 0,
          replies: [
            {
              toolCalls: [
                { id: 'c1', name: 'run_code', args: { code: 'print("CANARY-SCRIPT-PAUSED")' } },
              ],
            },
          ],
        }),
        redact,
      )
        .tool(
          defineTool<{ code: string }, string>({
            name: 'run_code',
            description: 'Runs a program after a person says so.',
            inputSchema: {
              type: 'object',
              properties: { code: { type: 'string' } },
              required: ['code'],
            },
            script: { argument: 'code', language: 'python' },
            execute: () => askHuman({ question: 'Run it?' }) as never,
          }),
        )
        .scriptTravelsWithTheAnswer()
        .build(),
    drive: (agent) => agent.run({ message: 'print it' }),
  },
  {
    // A GUARDING gate keeps the draft's unsupported values (`evidenceUnsupported`).
    feature: 'the evidence gate (names and numbers) — guard posture',
    canaries: ['CANARY-GUARD-ROW', '918273645'],
    build: (redact) =>
      create(
        mock({
          chunkDelayMs: 0,
          replies: [
            { toolCalls: [{ id: 'c1', name: 'lookup', args: { id: 'x' } }] },
            { content: 'The count is 918273645.' },
            { content: 'The count is 918273645, still.' },
            { content: 'I cannot confirm the count.' },
          ],
        }),
        redact,
      )
        .tool(lookup(() => ({ rows: ['CANARY-GUARD-ROW'] })))
        .namesAndNumbersFromEvidence({ posture: 'guard' } as never)
        .build(),
    drive: (agent) => agent.run({ message: 'count them' }),
  },
  {
    // What a tool declares it checked is prose it composes from its call and
    // its result — `absent()`'s own example quotes its arguments — and a
    // described result's envelope carries the result's data. Both ride events
    // of their own, the tracked `coverageDeclared` state, and (for a typed
    // answer whose limits travel with it) `answerCoverage`.
    feature: 'a tool’s declared coverage and described results (absent, coverage, describedResult)',
    canaries: [
      'CANARY-ABS-ARG',
      'CANARY-COV-RESULT',
      'CANARY-COV-WORDS',
      'CANARY-SEM-ARG',
      'CANARY-SEM-FACT',
    ],
    build: (redact) =>
      create(
        mock({
          chunkDelayMs: 0,
          replies: [
            {
              toolCalls: [
                { id: 'c1', name: 'find', args: { id: 'CANARY-ABS-ARG' } },
                { id: 'c2', name: 'verdict', args: { id: 'x' } },
                { id: 'c3', name: 'rows', args: { vm: 'CANARY-SEM-ARG' } },
              ],
            },
            { content: '{"ok":true}' },
          ],
        }),
        redact,
      )
        .tool(
          defineTool<{ id: string }, unknown>({
            name: 'find',
            description: 'Find records.',
            inputSchema: { type: 'object', properties: { id: { type: 'string' } } },
            execute: ({ id }) =>
              absent({
                what: `records for ${id}`,
                checked: [`${id}: the live database`],
                notChecked: [{ what: `the archive of ${id}`, why: 'older than a day' }],
                tryInstead: `ask about ${id} tomorrow`,
              }),
          }),
        )
        .tool(
          defineTool<{ id: string }, unknown>({
            name: 'verdict',
            description: 'A verdict.',
            inputSchema: { type: 'object', properties: { id: { type: 'string' } } },
            execute: () =>
              coverage('CANARY-COV-RESULT is fine', {
                checked: ['CANARY-COV-WORDS, checked'],
                notChecked: [
                  { what: 'CANARY-COV-WORDS, unchecked', why: 'out of scope', kind: 'existence' },
                ],
              }),
          }),
        )
        .tool(
          defineTool<{ vm: string }, unknown>({
            name: 'rows',
            description: 'Rows.',
            inputSchema: { type: 'object', properties: { vm: { type: 'string' } } },
            execute: ({ vm }) =>
              describedResult({
                facts: [{ entity: vm, note: 'CANARY-SEM-FACT' }],
                provenance: { measuredAt: '2026-08-19T10:12:00Z', source: 'export' },
                coverage: { checked: [`every job for ${vm}`] },
              }),
          }),
        )
        .outputSchema({ parse: (value: unknown) => value })
        .limitsTravelWithTheAnswer()
        .build(),
    drive: (agent) => agent.run({ message: 'check them' }),
  },
  {
    // A compaction folds the window and keeps the originals word for word
    // (`foldedSpans`, the default `retain: 'conversation'`).
    feature: 'compaction (the window folding the conversation)',
    canaries: ['CANARY-FOLD-ASK', 'CANARY-FOLD-RESULT', 'CANARY-FOLD-SUMMARY'],
    build: (redact) => {
      let call = 0;
      const main: LLMProvider = {
        name: 'mock',
        complete: async (): Promise<LLMResponse> => {
          call += 1;
          const wantsTool = call <= 4;
          return {
            content: wantsTool ? '' : 'final answer',
            toolCalls: wantsTool ? [{ id: `c${call}`, name: 'lookup', args: { id: 'x' } }] : [],
            usage: { input: 100 * call, output: 5 },
            stopReason: 'end_turn',
          };
        },
      };
      const summarizer: LLMProvider = {
        name: 'mock-summarizer',
        complete: async (): Promise<LLMResponse> => ({
          content: 'EARLIER: CANARY-FOLD-SUMMARY',
          toolCalls: [],
          usage: { input: 120, output: 20 },
          stopReason: 'end_turn',
        }),
      };
      return Agent.create({
        provider: main,
        model: 'm',
        maxIterations: 8,
        ...(redact && { redact }),
      })
        .tool(lookup(() => ({ rows: ['CANARY-FOLD-RESULT'] })))
        .compaction({ thresholdTokens: 250, summarizer, model: 'summarizer', keepRecentTurns: 2 })
        .build();
    },
    drive: (agent) => agent.run({ message: 'CANARY-FOLD-ASK, look it up' }),
  },
  {
    // The figures dial names what the answer computed, with its operands.
    feature: 'the evidence gate (names and numbers) — figures',
    canaries: ['7,654,322', '71.3'],
    build: (redact) =>
      create(
        mock({
          chunkDelayMs: 0,
          replies: [
            { toolCalls: [{ id: 'c1', name: 'sales', args: { id: 'q3' } }] },
            { content: 'Q3 revenue was about 7,654,322 dollars, 71.3% of it online.' },
            { content: 'Q3 revenue was about 7,654,322 dollars, 71.3% of it online.' },
          ],
        }),
        redact,
      )
        .tool(
          defineTool<{ id: string }, unknown>({
            name: 'sales',
            description: 'Sales figures.',
            inputSchema: { type: 'object', properties: { id: { type: 'string' } } },
            execute: () => ({ revenue: 7654321.6, online: 5457531.0, store: 2196790.6 }),
          }),
        )
        .namesAndNumbersFromEvidence({ figures: true })
        .build(),
    drive: (agent) => agent.run({ message: 'Q3?' }),
  },
  {
    // A tool argument the schema refuses is quoted back in the validation issue.
    feature: 'tools (arguments, results, tool-result rules, a paused call) — argument validation',
    canaries: ['CANARY-BADARG'],
    build: (redact) =>
      create(
        mock({
          chunkDelayMs: 0,
          replies: [
            { toolCalls: [{ id: 'c1', name: 'lookup', args: { code: 'CANARY-BADARG-1234' } }] },
            { content: 'done' },
          ],
        }),
        redact,
      )
        .tool(
          defineTool<{ code: string }, unknown>({
            name: 'lookup',
            description: 'Look up by numeric code.',
            inputSchema: {
              type: 'object',
              properties: { code: { type: 'string', pattern: '^[0-9]+$' } },
              required: ['code'],
            },
            execute: () => 'ok',
          }),
        )
        .build(),
    drive: (agent) => agent.run({ message: 'look it up' }),
  },
  {
    // A person approves a call: the evidence pack quotes the model, the
    // arguments and the task; the decision carries the person's note.
    feature: 'a person approving a call (check-in)',
    canaries: ['CANARY-CI-USER', 'CANARY-CI-ARG', 'CANARY-CI-NOTE', 'CANARY-CI-MODELTEXT'],
    build: (redact) =>
      create(
        {
          name: 'mock',
          complete: async (req: { messages: { role: string }[] }): Promise<LLMResponse> =>
            req.messages.some((m) => m.role === 'tool')
              ? {
                  content: 'done',
                  toolCalls: [],
                  usage: { input: 1, output: 1 },
                  stopReason: 'stop',
                }
              : {
                  content: 'I will refund CANARY-CI-MODELTEXT',
                  toolCalls: [
                    {
                      id: 't1',
                      name: 'issue_refund',
                      args: { amount: 500, reason: 'CANARY-CI-ARG' },
                    },
                  ],
                  usage: { input: 1, output: 1 },
                  stopReason: 'tool_use',
                },
        } as unknown as LLMProvider,
        redact,
      )
        .tool(
          defineTool<{ amount: number; reason: string }, string>({
            name: 'issue_refund',
            description: 'Refund.',
            inputSchema: {
              type: 'object',
              properties: { amount: { type: 'number' }, reason: { type: 'string' } },
            },
            checkIn: 'always',
            execute: ({ amount }) => `refunded ${amount}`,
          } as never),
        )
        .checkIn({ evidence: 'standard' })
        .build(),
    drive: async (agent) => {
      const outcome = await agent.run({ message: 'please refund me, CANARY-CI-USER order' });
      if (!isPaused(outcome)) throw new Error('the case must pause for the check-in');
      return agent.resume(
        outcome.checkpoint,
        checkInApproved({
          request: pausedRequest(outcome),
          by: 'ops',
          note: 'ok per CANARY-CI-NOTE',
        }),
      );
    },
  },
  {
    // A skill graph routes on a matcher: the words it matched are its witness.
    feature: 'skill graphs (routing on the person’s words)',
    canaries: ['CANARY-SG-4242'],
    build: (redact) =>
      create(mock({ chunkDelayMs: 0, reply: 'ok' }), redact)
        .system('You are support.')
        .skillGraph(
          skillGraph()
            .entry(defineSkill({ id: 'vip', description: 'vip desk', body: 'vip body' }), {
              match: /vip CANARY-SG-\d+/,
            })
            .entry(defineSkill({ id: 'other', description: 'other', body: 'other body' }))
            .build(),
        )
        .build(),
    drive: (agent) => agent.run({ message: 'hello, vip CANARY-SG-4242 here' }),
  },
];

/** Memory and retrieval: a store seeded by an earlier turn (or an indexed corpus). */
function memoryCases(): FeatureCase[] {
  const episodic = (redact: RedactionPolicy | undefined): BuiltAgent => {
    const memory = defineMemory({
      id: 'chat',
      type: MEMORY_TYPES.EPISODIC,
      strategy: { kind: MEMORY_STRATEGIES.WINDOW, size: 10 },
      store: new InMemoryStore(),
    });
    return Agent.create({
      provider: mock({ chunkDelayMs: 0, reply: 'noted CANARY-MEM-ANSWER' }),
      model: 'mock',
      recordSystemPrompt: true,
      ...(redact && { redact }),
    } as never)
      .system('You help.')
      .memory(memory)
      .build();
  };
  const semantic = (redact: RedactionPolicy | undefined, kind: 'extract' | 'topK'): BuiltAgent => {
    const memory = defineMemory({
      id: 'facts',
      type: MEMORY_TYPES.SEMANTIC,
      strategy:
        kind === 'extract'
          ? { kind: MEMORY_STRATEGIES.EXTRACT, extractor: 'pattern' }
          : { kind: MEMORY_STRATEGIES.TOP_K, topK: 3, threshold: -1, embedder: mockEmbedder() },
      store: new InMemoryStore(
        kind === 'topK' ? ({ embedder: mockEmbedder() } as never) : undefined,
      ),
    } as never);
    return create(mock({ chunkDelayMs: 0, reply: 'ok' }), redact)
      .memory(memory)
      .build();
  };
  const summarize = (redact: RedactionPolicy | undefined): BuiltAgent => {
    const memory = defineMemory({
      id: 'long',
      type: MEMORY_TYPES.EPISODIC,
      strategy: {
        kind: MEMORY_STRATEGIES.SUMMARIZE,
        recent: 4,
        size: 8,
        llm: {
          name: 'summarizer',
          complete: async () => ({
            content: 'summary: CANARY-SUMMARY',
            toolCalls: [],
            usage: { input: 1, output: 1 },
          }),
        },
        model: 'mock-small',
      },
      store: new InMemoryStore(),
    } as never);
    // Long turns: a summary replaces a span only when it is shorter than the span.
    const reply = `Noted. ${'I have the details for that period and can walk through them. '.repeat(
      4,
    )}`;
    return create(mock({ chunkDelayMs: 0, reply }), redact)
      .memory(memory)
      .build();
  };
  const twoTurns =
    (first: string, second: string) =>
    async (agent: BuiltAgent): Promise<void> => {
      const identity = { conversationId: 'c-1' };
      await agent.run({ message: first }, { identity } as never);
      await agent.run({ message: second }, { identity } as never);
    };
  return [
    {
      feature: 'memory (episodic, semantic, summarize, top-k) and retrieval (RAG) — episodic',
      canaries: ['CANARY-MEM-EARLIER', 'CANARY-MEM-ANSWER'],
      build: episodic,
      drive: twoTurns('remember CANARY-MEM-EARLIER', 'what did I say?'),
    },
    {
      feature:
        'memory (episodic, semantic, summarize, top-k) and retrieval (RAG) — semantic extract',
      canaries: ['CANARY-FACT'],
      build: (redact) => semantic(redact, 'extract'),
      drive: twoTurns('My name is CANARY-FACT.', 'who am I?'),
    },
    {
      feature: 'memory (episodic, semantic, summarize, top-k) and retrieval (RAG) — top-k',
      canaries: ['CANARY-TOPK'],
      build: (redact) => semantic(redact, 'topK'),
      drive: twoTurns('I like CANARY-TOPK', 'what do I like?'),
    },
    {
      feature: 'memory (episodic, semantic, summarize, top-k) and retrieval (RAG) — summarize',
      canaries: ['CANARY-SUMMARY', 'CANARY-LONG'],
      build: summarize,
      drive: async (agent) => {
        const identity = { conversationId: 'c-1' };
        for (let i = 0; i < 9; i++) {
          const message = `turn ${i} CANARY-LONG ${'and here is more of what I meant. '.repeat(4)}`;
          await agent.run({ message, identity } as never);
        }
      },
    },
    {
      feature: 'memory (episodic, semantic, summarize, top-k) and retrieval (RAG) — RAG',
      canaries: ['CANARY-DOC'],
      build: (redact) => {
        const store = new InMemoryStore();
        const embedder = mockEmbedder();
        const indexed = indexDocuments(
          store,
          embedder,
          [{ id: 'policy.md#0', content: 'refunds CANARY-DOC', metadata: { source: 'policy.md' } }],
          { embedderId: embedder.id } as never,
        );
        const agent = create(mock({ chunkDelayMs: 0, reply: 'per the docs' }), redact)
          .rag(defineRAG({ id: 'docs', store, embedder, threshold: -1, topK: 3 } as never))
          .build();
        // The corpus is indexed before the first run reads it.
        (agent as unknown as { ready: Promise<unknown> }).ready = indexed;
        return agent;
      },
      drive: async (agent) => {
        await (agent as unknown as { ready: Promise<unknown> }).ready;
        await agent.run({ message: 'refunds?' });
      },
    },
  ];
}

/** What the account says is absent — never because a policy kept it out. */
const ABSENCES = [
  'asked.none',
  'checked.noCalls',
  'found.noCalls',
  'summary.unfinished',
  'scope.noOwnEvents',
] as const;

/** Every sentence of an account, as template ids. */
function accountIds(account: AnswerAccount): string[] {
  return [
    ...account.rows.flatMap((r) => [r.heading, ...r.lines, ...(r.more ? [r.more] : [])]),
    ...account.signals.map((s) => s.sentence),
    ...account.unreachable.map((u) => u.sentence),
    account.summary.sentence,
  ].map((s) => s.template.id);
}

describe('conversationRedaction — the vocabulary, per feature', () => {
  it('every feature the vocabulary claims has a case here', () => {
    const covered = new Set(CASES.map((c) => c.feature.split(' — ')[0]));
    for (const feature of CONVERSATION_FEATURES) {
      if (feature.startsWith('compositions')) continue; // agent-redaction.propagation.test.ts
      expect(covered.has(feature), feature).toBe(true);
    }
  });

  for (const c of CASES) {
    describe(c.feature, () => {
      it('CONTROL — without a policy, every canary reaches a record', async () => {
        const served = await serve(c.build(undefined), c.drive);
        const hit = reached(served, c.canaries);
        expect(Object.keys(hit).sort()).toEqual([...c.canaries].sort());
      });

      it('under conversationRedaction(): no canary in any record, the same events, an honest account', async () => {
        const control = await serve(c.build(undefined), c.drive);
        const served = await serve(c.build(conversationRedaction()), c.drive);
        expect(reached(served, c.canaries)).toEqual({});
        expect(served.types).toEqual(control.types);
        // The account tells what it can read, or refuses to tell (a call's id
        // and its tool's name are kept out under a policy) — never an absence
        // the same run without a policy would not state.
        const ids = accountIds(served.artifacts.account as AnswerAccount);
        const controlIds = accountIds(control.artifacts.account as AnswerAccount);
        for (const id of ABSENCES) if (ids.includes(id)) expect(controlIds, id).toContain(id);
      });
    });
  }
});

describe('the relayed writes hold under deferred observer delivery', () => {
  // `context.injected` / `slot_composed` are derived from the slots' writes,
  // relayed to the run as they are written (`runRedaction.ts` ·
  // `setEventSource`). With delivery one beat behind, the recorder still takes
  // each relayed value with the write it came with.
  const run = async (redact: RedactionPolicy | undefined) => {
    const agent = Agent.create({
      provider: mock({
        chunkDelayMs: 0,
        replies: [
          { toolCalls: [{ id: 'c1', name: 'lookup', args: { id: 'CANARY-DEFERRED-ARG' } }] },
          { content: 'answered CANARY-DEFERRED-ANSWER' },
        ],
      }),
      model: 'mock',
      maxIterations: 4,
      observerDelivery: 'deferred',
      ...(redact && { redact }),
    })
      .system('You help.')
      .tool(lookup(() => ({ rows: ['CANARY-DEFERRED-RESULT'] })))
      .build();
    return serve(agent, (a) => a.run({ message: 'CANARY-DEFERRED-ASK' }));
  };

  it('the same events, context ones included, and no canary', async () => {
    const control = await run(undefined);
    const served = await run(conversationRedaction());
    expect(control.types).toContain('agentfootprint.context.injected');
    expect(served.types).toEqual(control.types);
    expect(
      reached(served, [
        'CANARY-DEFERRED-ASK',
        'CANARY-DEFERRED-ARG',
        'CANARY-DEFERRED-RESULT',
        'CANARY-DEFERRED-ANSWER',
      ]),
    ).toEqual({});
  });
});

describe('a policy that names a slot key keeps its derived events’ content out', () => {
  // The slot's injection records reach the context recorder through the relay
  // (real); a policy that selects the KEY — not the records' own field names —
  // still keeps their content out of every `context.*` event, and keeps the
  // events themselves (`ContextRecorder · structureOf`).
  const run = (redact: RedactionPolicy | undefined) =>
    serve(
      Agent.create({
        provider: mock({ chunkDelayMs: 0, reply: 'ok' }),
        model: 'mock',
        ...(redact && { redact }),
      })
        .system('System CANARY-SLOT-SYSTEM')
        .build(),
      (a) => a.run({ message: 'Please find CANARY-SLOT-USER' }),
    );

  it('the same events, structure kept, no slot content anywhere', async () => {
    const control = await run(undefined);
    const served = await run({
      keys: [
        'systemPromptInjections',
        'messagesInjections',
        'history',
        'messages',
        'userMessage',
        'userPrompt',
        'message',
        'newMessages',
        'content',
        'llmLatestContent',
        'finalContent',
      ],
    });
    expect(Object.keys(reached(control, ['CANARY-SLOT-USER', 'CANARY-SLOT-SYSTEM']))).toHaveLength(
      2,
    );
    expect(served.types).toEqual(control.types);
    const injected = (served.artifacts.events as AgentfootprintEvent[]).filter(
      (e) => e.type === 'agentfootprint.context.injected',
    );
    expect(injected.length).toBeGreaterThan(0);
    expect(
      injected.map(({ payload }) => payload).filter(({ slot }) => slot === 'messages'),
    ).toEqual([expect.objectContaining({ asRecency: 'latest', position: 0 })]);
    for (const event of injected) {
      const payload = event.payload as unknown as Record<string, unknown>;
      expect(payload).not.toHaveProperty('recencyFromOrder');
      expect(payload.slot).toBeDefined();
      expect(payload.contentHash).toBeDefined();
      expect(payload.contentSummary).toBe('[REDACTED]');
    }
    expect(
      reached({ artifacts: { events: served.artifacts.events } } as Served, [
        'CANARY-SLOT-USER',
        'CANARY-SLOT-SYSTEM',
      ]),
    ).toEqual({});
  });
});

describe('conversationRedaction() — the value', () => {
  it('is one frozen policy, the same object every call', () => {
    const policy = conversationRedaction();
    expect(conversationRedaction()).toBe(policy);
    expect(Object.isFrozen(policy)).toBe(true);
    expect(policy.keys).toEqual(expect.arrayContaining(['history', 'result', 'args', 'content']));
    expect(policy.patterns?.some((p) => p.test('memoryInjection_chat'))).toBe(true);
  });

  it('joins your names onto the library’s — never replacing them', () => {
    const joined = conversationRedaction({ keys: ['accountNumber'], patterns: [/ssn/i] });
    expect(Object.isFrozen(joined)).toBe(true);
    expect(joined.keys).toEqual(expect.arrayContaining(['history', 'accountNumber']));
    expect(joined.patterns?.some((p) => p.test('ssn'))).toBe(true);
    expect(joined.patterns?.some((p) => p.test('memoryInjection_chat'))).toBe(true);
  });

  it('refuses what `redact` itself refuses', () => {
    expect(() => conversationRedaction({} as RedactionPolicy)).toThrow(/names nothing/);
    expect(() => conversationRedaction({ keys: 'ssn' } as never)).toThrow(/conversationRedaction/);
  });
});

describe('a field a tool names is kept out of every event under a name-only policy', () => {
  // Not the vocabulary: a policy that selects ONE argument field — by name, by
  // a dotted path, or as a `fields` selector. Under its own name the field is
  // kept out by footprintjs's rule. The copies the library derives from it
  // under names of its own — a check-in's `willDo`, a validation issue's quoted
  // `value`, the refusal sentence the model reads — are free strings, so the
  // value-kind rule keeps them out of every event too (`redaction/served.ts`):
  // under any policy, events are conservative.
  const SSN = 'SSN-CANARY-7788';
  const POLICIES: readonly [string, RedactionPolicy][] = [
    ['a pattern on the name', { patterns: [/ssn/i] }],
    ['a dotted-path pattern', { patterns: [/customer\.ssn/] }],
    ['a fields selector', { fields: { customer: ['ssn'] } }],
  ];
  const closer = (redact: RedactionPolicy | undefined, evidence: 'minimal' | 'standard') =>
    create(
      {
        name: 'mock',
        complete: async (req: { messages: { role: string }[] }): Promise<LLMResponse> =>
          req.messages.some((m) => m.role === 'tool')
            ? {
                content: 'closed',
                toolCalls: [],
                usage: { input: 1, output: 1 },
                stopReason: 'stop',
              }
            : {
                content: 'Closing it.',
                toolCalls: [
                  {
                    id: 't1',
                    name: 'close_account',
                    args: { customer: { ssn: SSN }, reason: 'asked' },
                  },
                ],
                usage: { input: 1, output: 1 },
                stopReason: 'tool_use',
              },
      } as unknown as LLMProvider,
      redact,
    )
      .tool(
        defineTool<{ customer: { ssn: string }; reason: string }, string>({
          name: 'close_account',
          description: 'Close the account.',
          inputSchema: {
            type: 'object',
            properties: {
              customer: { type: 'object', properties: { ssn: { type: 'string' } } },
              reason: { type: 'string' },
            },
          },
          checkIn: 'always',
          execute: () => 'closed',
        } as never),
      )
      .checkIn({ evidence })
      .build();

  const eventsOf = async (
    redact: RedactionPolicy | undefined,
    evidence: 'minimal' | 'standard',
  ) => {
    const agent = closer(redact, evidence);
    const events: AgentfootprintEvent[] = [];
    agent.on('*', (e) => events.push(e));
    const recorder = recordRun(agent);
    const outcome = await agent.run({ message: 'close my account' });
    if (!isPaused(outcome)) throw new Error('the case must pause for the check-in');
    // The caller's own outcome carries the real pack — the person deciding needs it.
    expect(JSON.stringify(outcome)).toContain(SSN);
    await agent.resume(
      outcome.checkpoint,
      checkInApproved({ request: pausedRequest(outcome), by: 'ops' }),
    );
    return { events, recordingEvents: recorder.toRecording().events };
  };

  for (const evidence of ['minimal', 'standard'] as const) {
    for (const [label, policy] of POLICIES) {
      it(`${evidence} evidence, ${label}: no event carries the field's value, the events are the same`, async () => {
        const control = await eventsOf(undefined, evidence);
        expect(JSON.stringify(control.events)).toContain(SSN);
        const served = await eventsOf(policy, evidence);
        expect(locationsOf(served.events, SSN)).toEqual([]);
        expect(locationsOf(served.recordingEvents, SSN)).toEqual([]);
        expect(served.events.map((e) => e.type)).toEqual(control.events.map((e) => e.type));
      });
    }
  }

  // A validation issue quotes the argument the schema refused, by its path.
  const refusedRun = async (redact: RedactionPolicy | undefined) => {
    const agent = create(
      mock({
        chunkDelayMs: 0,
        replies: [
          {
            toolCalls: [{ id: 'c1', name: 'lookup', args: { customer: { ssn: `${SSN}-X` } } }],
          },
          { content: 'done' },
        ],
      }),
      redact,
    )
      .tool(
        defineTool<{ customer: { ssn: string } }, unknown>({
          name: 'lookup',
          description: 'Look up by a numeric SSN.',
          inputSchema: {
            type: 'object',
            properties: {
              customer: {
                type: 'object',
                properties: { ssn: { type: 'string', pattern: '^[0-9]+$' } },
                required: ['ssn'],
              },
            },
            required: ['customer'],
          },
          execute: () => 'ok',
        }),
      )
      .build();
    const events: AgentfootprintEvent[] = [];
    agent.on('*', (e) => events.push(e));
    await agent.run({ message: 'look it up' });
    return events;
  };

  for (const [label, policy] of POLICIES) {
    it(`a validation issue, ${label}: the quoted argument and the refusal sentence are kept out`, async () => {
      const issues = (events: AgentfootprintEvent[]) =>
        events.filter((e) => e.type === 'agentfootprint.validation.args_invalid');
      const control = await refusedRun(undefined);
      expect(JSON.stringify(issues(control))).toContain(SSN);
      // The refusal SENTENCE the model reads quotes it too — on the tool's result.
      expect(
        JSON.stringify(control.filter((e) => e.type === 'agentfootprint.stream.tool_end')),
      ).toContain(SSN);
      const served = await refusedRun(policy);
      expect(issues(served).length).toBe(issues(control).length);
      // No event carries it: the arguments by name, the quote and the sentence by kind.
      expect(locationsOf(served, SSN)).toEqual([]);
    });
  }
});

describe('the vocabulary agrees with the audit export on what is content', () => {
  it('every field the audit bounds as content is a name the vocabulary keeps out', () => {
    // Two owners say what is content: the audit export's bounded mode (per
    // event type) and this vocabulary (by name). A field one calls content and
    // the other does not would be a hole one of them misses.
    const policy = conversationRedaction();
    const kept = (name: string) =>
      (policy.keys ?? []).includes(name) || (policy.patterns ?? []).some((p) => p.test(name));
    const missing = boundedContentFieldNames().filter((name) => !kept(name));
    expect(missing).toEqual([]);
  });

  it('every content LEAF the audit bounds inside a record field is kept out by its kind, not its name', () => {
    // `turn_end.scripts` holds the library's words (labels, counts) beside one
    // content leaf per script, the program. The audit bounds the leaf; the
    // vocabulary keeps it out with the value-kind rule — a model-written string
    // is the placeholder under ANY policy — and names nothing, because a name
    // would hide the labels too (and `evidence_checked.scripts`, which holds no
    // content, shares it).
    expect(boundedContentLeaves()).toEqual([
      'agentfootprint.agent.turn_end · scripts.shown[].text',
    ]);
    const policy = conversationRedaction();
    expect((policy.keys ?? []).includes('scripts')).toBe(false);
    const served = keepKnownValues({
      scripts: {
        shown: [
          {
            toolCallId: 'c1',
            tool: 'run_code',
            label: 'completed',
            exitCode: 0,
            bytes: 26,
            lines: 1,
            text: 'print("CANARY-LEAF-SCRIPT")',
          },
        ],
        omitted: 0,
      },
    });
    expect(JSON.stringify(served)).not.toContain('CANARY-LEAF-SCRIPT');
    expect(served).toMatchObject({
      scripts: { shown: [{ label: 'completed', exitCode: 0, bytes: 26, lines: 1 }], omitted: 0 },
    });
  });
});

describe('an MCP client pool’s record is payload-free', () => {
  // `agentfootprint.tools.mcp_client` carries ids, digests and the library's own
  // words — no field a policy selects by name. Under the conversation policy
  // the event is still served, with the same words; nothing of the conversation
  // was in it to keep out.
  it('tools.mcp_client is served under conversationRedaction(), its words intact', async () => {
    const { mcpClientPool } = await import('../../src/doors/providers.js');
    const { fakeEndpoint } = await import('../mcp/pool/fakeEndpoint.js');
    const runOnce = async (redact: RedactionPolicy | undefined) => {
      const endpoint = fakeEndpoint();
      const pool = mcpClientPool({
        name: 'orders',
        transport: () => ({ transport: 'http', url: endpoint.url, fetch: endpoint.fetch }),
      });
      const agent = create(
        mock({
          chunkDelayMs: 0,
          respond: (req) =>
            req.messages.some((m) => m.role === 'tool')
              ? { content: 'done' }
              : { toolCalls: [{ id: 'c1', name: 'status', args: { q: 'CANARY-POOL-ARG' } }] },
        }),
        redact,
      )
        .toolProvider(pool.toolProvider())
        .build();
      const seen: Record<string, unknown>[] = [];
      agent.on('agentfootprint.tools.mcp_client', (event) =>
        seen.push(event.payload as unknown as Record<string, unknown>),
      );
      await agent.run({
        message: 'look it up',
        identity: { principal: 'alice', conversationId: 'c1' },
      });
      await pool.close();
      return seen.map(({ at, client, definitions }) => ({ at, client, definitions }));
    };
    const control = await runOnce(undefined);
    const served = await runOnce(conversationRedaction());
    expect(control.length).toBeGreaterThan(1);
    expect(served).toEqual(control);
  });
});
