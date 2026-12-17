/**
 * The data behind /how-we-debug. It runs one weather agent with a planted bug (the
 * tool's station lookup sends SF to station LAX) and a scripted mock model, saves the
 * run with `recordRun`, reads the saving back as plain JSON, and then walks back from
 * the wrong answer with the library's own read tools, through their public doors:
 * `traceToolpack` + `callTraceTool`, `servedAt` and `accountForAnswer`. It keeps what
 * each one gave back: the read tools' text as it is, servedAt's return whole as JSON,
 * and accountForAnswer's rows as text, labelled as trimmed (the whole return is ~10 KB).
 *
 * Every one of those reads is pure: no model is called and nothing runs again. Nothing
 * on the page is typed by hand. `npm run gen:how-we-debug` writes the fixture, and
 * `scripts/test/how-we-debug.test.mts` runs this again and fails when one value differs.
 */
import { createRequire } from 'node:module';
import { Agent, defineTool, servedAt } from 'agentfootprint';
import { accountForAnswer, callTraceTool, recordRun, traceToolpack } from 'agentfootprint/observe';
import { mock } from 'agentfootprint/providers';
import type { LineFrom } from '../../components/home/clay/floor.ts';
import type { BoardLine, DebugWalk, Read } from '../../components/home/how-we-debug/types.ts';
import { OTHER_TOOLS } from '../how-it-works/record.mts';

export const QUESTION = 'Weather in SF?';
/** The scripted model's answer. It repeats what the tool said: the bug is not in the model. */
export const ANSWER = 'It is sunny and 88F in SF.';

/** The planted bug: SF's weather station is SFO, but the lookup says LAX. */
const STATION: Readonly<Record<string, string>> = { SF: 'LAX', LA: 'LAX' };
const READING: Readonly<Record<string, string>> = { LAX: 'sunny, 88F', SFO: 'fog, 58F' };
export const BUG = { city: 'SF', station: STATION.SF! } as const;

function fail(message: string): never {
  throw new Error(`how-we-debug: ${message}`);
}

/** One match of a pattern, or a loud failure: a changed answer must not become a wrong page. */
function grab(text: string, pattern: RegExp, what: string): RegExpExecArray {
  const found = pattern.exec(text);
  if (!found) fail(`${what}: the answer no longer reads as expected:\n${text}`);
  return found;
}

function build() {
  const weather = defineTool({
    name: 'weather',
    description: 'Current weather for a city',
    inputSchema: { type: 'object', properties: { city: { type: 'string' } } },
    execute: (args: { city?: string }) => {
      const city = String(args.city);
      const station = STATION[city] ?? 'none';
      return `${city}: ${READING[station] ?? 'no reading'} (station ${station})`;
    },
  });
  /* The same four other tools the How it works agents register: the ring around the model is the same ring. */
  const others = OTHER_TOOLS.map(({ name, description, key }) =>
    defineTool({
      name,
      description,
      inputSchema: { type: 'object', properties: { [key]: { type: 'string' } } },
      execute: () => {
        throw new Error(`${name} is never called in this run`);
      },
    }),
  );
  const provider = mock({
    replies: [{ toolCalls: [{ id: 'call-1', name: 'weather', args: { city: BUG.city } }] }, { content: ANSWER }],
  });
  return others.reduce((agent, other) => agent.tool(other), Agent.create({ provider, model: 'mock' }).tool(weather)).build();
}

interface Bundle {
  readonly stageId: string;
  readonly runtimeStageId: string;
  readonly overwrite?: Record<string, unknown>;
  readonly trace?: readonly { readonly path: string; readonly verb: string }[];
}

interface Message {
  readonly role: string;
  readonly content?: unknown;
  readonly toolCalls?: readonly { readonly name: string; readonly args?: unknown }[];
}

/** A message's words, or a tool request as `name(args)`. */
const wordsOf = (message: Message) =>
  message.toolCalls?.length
    ? message.toolCalls.map((call) => `${call.name}(${JSON.stringify(call.args ?? {})})`).join(', ')
    : String(message.content ?? '');

const fromOf = (role: string): LineFrom => {
  if (role === 'user') return 'person';
  if (role === 'assistant') return 'model';
  if (role === 'tool') return 'tool';
  fail(`a history entry with role ${role}`);
};

/** The lines the board shows: the conversation as the run committed it, then the answer it last wrote. */
function boardOf(log: readonly Bundle[], state: Record<string, unknown>): BoardLine[] {
  const out: BoardLine[] = [];
  let length = 0;
  let answer: BoardLine | undefined;
  log.forEach((bundle, commit) => {
    for (const { path, verb } of bundle.trace ?? []) {
      const written = bundle.overwrite?.[path];
      const at = { stage: bundle.stageId, runtimeStageId: bundle.runtimeStageId, commit };
      if (path === 'llmLatestContent' && typeof written === 'string' && written) {
        answer = { id: path, key: path, ...at, from: 'model', value: written };
      }
      if (path !== 'history' || !Array.isArray(written)) continue;
      if (verb !== 'append' && verb !== 'set') fail(`history written with ${verb}`);
      const start = verb === 'append' ? length : 0;
      (written as Message[]).forEach((message, i) => {
        if (start + i < length) return;
        out.push({ id: `history[${start + i}]`, key: path, ...at, from: fromOf(message.role), value: wordsOf(message) });
      });
      length = start + written.length;
    }
  });
  const history = state.history as Message[];
  if (!Array.isArray(history) || history.length !== length) fail('the history in the final state differs from what the log wrote');
  history.forEach((message, i) => {
    if (out[i]?.value !== wordsOf(message)) fail(`history[${i}] differs from what its commit wrote`);
  });
  if (!answer || answer.value !== state.llmLatestContent) fail('no committed answer');
  return [...out, answer];
}

const callOf = (tool: string, args: Record<string, unknown>) =>
  `${tool}(${JSON.stringify(args).replace(/"(\w+)":/g, '$1: ').replace(/"/g, "'").replace(/,/g, ', ')})`;

/** Runs the agent once and gives back its recording as a saved file holds it: plain JSON, read with no agent around. */
export async function recordTheRun() {
  const agent = build();
  const recorder = recordRun(agent);
  const said = await agent.run({ message: QUESTION });
  if (said !== ANSWER) fail(`the agent said ${String(said)}`);
  /* What a saved file holds: plain JSON, read again with no agent around. Everything below reads only this. */
  const recording = JSON.parse(JSON.stringify(recorder.toRecording()));
  recorder.stop();
  await agent.shutdown?.();
  return recording;
}

export async function recordHowWeDebug(): Promise<DebugWalk> {
  const recording = await recordTheRun();
  const snapshot = recording.snapshot as { commitLog: Bundle[]; sharedState: Record<string, unknown> };
  const board = boardOf(snapshot.commitLog, snapshot.sharedState);

  const tools = traceToolpack({ snapshot: recording.snapshot, events: recording.events });
  const ask = async (tool: string, args: Record<string, unknown>): Promise<Read> => ({
    tool,
    call: callOf(tool, args),
    output: await callTraceTool(tools, tool, args),
  });

  /* 2. Who wrote this answer? */
  const whoArgs = { key: 'llmLatestContent' };
  const who = await ask('who_wrote', whoArgs);
  const [, writer, stageName] = grab(who.output, /was last written by (\S+) — "([^"]+)"/, 'who_wrote');
  const epochs: string[] = [];
  for (let k = 1; servedAt(recording.snapshot, k); k++) epochs.push(servedAt(recording.snapshot, k)!.callRuntimeStageId);
  const callNumber = epochs.indexOf(writer!) + 1;
  if (callNumber < 1) fail(`${writer} is not one of the model's calls`);

  /* 3. What did the model see on that call? */
  const view = servedAt(recording.snapshot, callNumber)!;
  const messages = (view.messages.asSent as readonly Message[]).map((message) => ({ role: message.role, text: wordsOf(message) }));
  const gaps = view.gaps.map(({ gap, why }) => ({ gap, why }));

  /* 4. Where did its last line come from? */
  const element = messages.length - 1;
  const born = await ask('backtrack', { variable: 'history', element });
  const [, bornAt, , verb, attribution, how] = grab(born.output, /— born at (\S+) \("([^"]+)", verb: (\w+), attribution: ([\w-]+) — ([^)]+)\)/, 'backtrack');
  const query = '88F';
  const find = await ask('find_in_trace', { query });
  const matches = [...find.output.matchAll(/^- (\S+) wrote '(\w+)' \((\w+)\)/gm)].map(([, runtimeStageId, key, v]) => ({ runtimeStageId: runtimeStageId!, key: key!, verb: v! }));
  if (!matches.length) fail('find_in_trace found nothing');

  /* 5. What did the tool do? */
  const toolCallId = 'call-1';
  const inspected = await ask('inspect_tool_call', { toolCallId });
  const line = (label: string) => grab(inspected.output, new RegExp(`^${label}: (.*)$`, 'm'), `inspect_tool_call ${label}`)[1]!;
  const [, toolName] = grab(inspected.output, /^TOOL CALL \S+ — (\S+)/m, 'inspect_tool_call name');
  const [, toolStep] = grab(inspected.output, /^step: (\S+)/m, 'inspect_tool_call step');
  const [, boundary] = grab(inspected.output, /⚠ boundary: (.*)$/m, 'inspect_tool_call boundary');

  /* 6. Explain this answer. */
  const account = accountForAnswer(recording);
  const rows = account.rows.map((row) => ({
    id: row.id,
    heading: row.heading.text,
    lines: row.lines.map((l) => ({ text: l.text, source: l.source, status: l.status })),
  }));

  return {
    recordedWith: `agentfootprint ${libraryVersion()}`,
    question: QUESTION,
    answer: ANSWER,
    bug: BUG,
    tools: view.tools.names,
    board,
    who: { ...who, key: whoArgs.key, runtimeStageId: writer!, stage: stageName!, callNumber, calls: epochs.length },
    saw: {
      tool: 'servedAt',
      call: `servedAt(recording.snapshot, ${callNumber})`,
      output: JSON.stringify(view, null, 2),
      epoch: view.epoch,
      callRuntimeStageId: view.callRuntimeStageId,
      messages,
      toolsOffered: view.tools.names,
      gaps,
    },
    born: { ...born, line: messages[element]!.text, runtimeStageId: bornAt!, verb: verb!, attribution: attribution!, how: how! },
    find: { ...find, query, matches },
    tool: {
      ...inspected,
      toolCallId,
      toolName: toolName!,
      runtimeStageId: toolStep!,
      proposed: line('proposed by the model'),
      ranWith: line('ran with'),
      result: line('result'),
      outcome: line('outcome'),
      boundary: boundary!,
    },
    account: {
      tool: 'accountForAnswer',
      call: 'accountForAnswer(recording)',
      output: rows.map((row) => `${row.heading}: ${row.lines.map((l) => l.text).join(' ')}`).join('\n'),
      trimmed: `Trimmed: each row's heading and its lines' text, one row a line. The whole return (${Math.round(JSON.stringify(account).length / 1000)} KB as JSON) also holds the run, the question, the answer, the facts and a summary, and gives every line its parts, template, source, status and pointers into the record.`,
      rows,
    },
  };
}

/** The version of the library that ran, read from the installed package. */
function libraryVersion(): string {
  const require = createRequire(import.meta.url);
  return (require('agentfootprint/package.json') as { version: string }).version;
}
