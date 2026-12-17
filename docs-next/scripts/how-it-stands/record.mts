/**
 * The data behind /how-it-stands. It runs nine small weather agents with a scripted
 * mock model against the library, each set up to show one check at work: the argument
 * check refusing a malformed call, a permission rule denying one, a check-in pausing
 * the run for a person, a tool declaring a gap, names-and-numbers flagging invented
 * values, your app's enforcing check passing, field checks observing, and nothing set.
 * Each run is saved with `recordRun`, read back as plain JSON, and judged by
 * `assessAnswer` from that saving alone. It keeps what the record holds.
 *
 * Nothing on the page is typed by hand. `npm run gen:how-it-stands` writes the
 * fixture, and `scripts/test/how-it-stands.test.mts` runs this again and fails when
 * one value differs.
 */
import { createRequire } from 'node:module';
import { Agent, absent, defineTool, isCheckInPause, toolFieldVerification } from 'agentfootprint';
import { accountForAnswer, assessAnswer, recordRun } from 'agentfootprint/observe';
import { mock } from 'agentfootprint/providers';
import { PermissionPolicy } from 'agentfootprint/security';
import type { LineFrom } from '../../components/home/clay/floor.ts';
import {
  STAND_RUN_IDS,
  type Gate,
  type LedgerRow,
  type StandData,
  type StandLine,
  type StandRun,
  type StandRunId,
} from '../../components/home/how-it-stands/types.ts';
import { OTHER_TOOLS } from '../how-it-works/record.mts';

export { STAND_RUN_IDS };
export const QUESTION = 'Weather in SF?';
/** What the weather tool returns when it runs. */
export const READING = { city: 'SF', tempF: 72, station: 'SFO' } as const;
/** The tool's contract, as the model is shown it: one city, nothing else. */
const SCHEMA = {
  type: 'object',
  properties: { city: { type: 'string' } },
  required: ['city'],
  additionalProperties: false,
} as const;

function fail(message: string): never {
  throw new Error(`how-it-stands: ${message}`);
}

const ask = (id: string, args: Record<string, unknown>) => ({ toolCalls: [{ id, name: 'weather', args }] });
const say = (content: string) => ({ content });

/** A typed answer: `{ city, tempF }`, or the parser throws. */
const WEATHER_ANSWER = {
  parse(value: unknown) {
    const { city, tempF } = (value ?? {}) as { city?: unknown; tempF?: unknown };
    if (typeof city !== 'string' || typeof tempF !== 'number' || !Number.isFinite(tempF)) throw new Error('Expected { city, tempF }.');
    return { city, tempF };
  },
};

interface Scenario {
  /** The builder calls that matter here, as the page names them. */
  readonly setup: readonly string[];
  /** What the scripted model says, in order. */
  readonly replies: readonly object[];
  /** What the weather tool returns, or a declared absence. */
  readonly returns: 'reading' | 'absent' | 'empty';
  /** Tool fields beyond name, description, schema and execute. */
  readonly tool?: Record<string, unknown>;
  readonly options?: Record<string, unknown>;
  /** The rest of the agent, given what the tool last returned to which call. */
  readonly more: (agent: ReturnType<typeof Agent.create>, last: { id?: string; reading?: typeof READING }) => ReturnType<typeof Agent.create>;
}

const RUNS: Readonly<Record<StandRunId, Scenario>> = {
  /* The argument check is on by default ('enforce'): the model's first call names the wrong key, so the tool does not run. */
  shape: {
    setup: ['.tool(weather)', '.answerLayer()'],
    replies: [ask('call-1', { town: 'SF' }), ask('call-2', { city: 'SF' }), say('It is 72F in SF.')],
    returns: 'reading',
    more: (agent) => agent.answerLayer(),
  },
  /* A permission rule the app passes in: this role may search, not ask for the weather. */
  rule: {
    setup: ["permissionChecker: PermissionPolicy.fromRoles({ guest: ['search'] }, 'guest')", '.tool(weather)', '.answerLayer()'],
    replies: [ask('call-1', { city: 'SF' }), say('I am not allowed to check the weather.')],
    returns: 'reading',
    options: { permissionChecker: PermissionPolicy.fromRoles({ guest: ['search'] }, 'guest') },
    more: (agent) => agent.answerLayer(),
  },
  /* The tool asks a person first, every time. The run pauses before the tool runs. */
  person: {
    setup: ["weather: checkIn: 'always'", '.checkIn()', '.answerLayer()'],
    replies: [ask('call-1', { city: 'SF' }), say('It is 72F in SF.')],
    returns: 'reading',
    tool: { checkIn: 'always' },
    more: (agent) => agent.checkIn().answerLayer(),
  },
  /* The tool says what it checked and what it did not. */
  gap: {
    setup: ['weather returns absent({ checked, notChecked })', '.answerLayer()'],
    replies: [ask('call-1', { city: 'SF' }), say('It is 72F in SF.')],
    returns: 'absent',
    more: (agent) => agent.answerLayer(),
  },
  /* The tool returns no rows and declares nothing about them. */
  empty: {
    setup: ['weather returns []', '.answerLayer()'],
    replies: [ask('call-1', { city: 'SF' }), say('I found no weather reading for SF.')],
    returns: 'empty',
    more: (agent) => agent.answerLayer(),
  },
  /* The answer names a sensor id no tool result held. */
  flag: {
    setup: ['.namesAndNumbersFromEvidence()', '.answerLayer()'],
    replies: [ask('call-1', { city: 'SF' }), say('It is 72F in SF, from sensor 4471-2093.')],
    returns: 'reading',
    more: (agent) => agent.namesAndNumbersFromEvidence().answerLayer(),
  },
  /* Your app's own check, enforcing (the default): the answer's temperature against the reading your app holds. */
  known: {
    setup: ['.outputSchema(weatherAnswer)', ".answerValidation({ id: 'weather-app', validate })", '.answerLayer()'],
    replies: [ask('call-1', { city: 'SF' }), say(JSON.stringify({ city: 'SF', tempF: 72 }))],
    returns: 'reading',
    more: (agent, last) =>
      agent
        .outputSchema(WEATHER_ANSWER)
        .answerValidation({
          id: 'weather-app',
          version: '1',
          validate: (answer) => ({
            checks: [
              {
                id: 'weather-app:temp-matches-reading',
                path: '/tempF',
                disposition: last.reading && (answer as { tempF?: number }).tempF === last.reading.tempF ? 'checked-pass' : 'checked-fail',
              },
            ],
          }),
        })
        .answerLayer(),
  },
  /* Field checks the library runs for your app: each answer field against the tool's reading. They observe by default. */
  fields: {
    setup: ['.outputSchema(weatherAnswer)', '.answerVerification(toolFieldVerification({ fields: city, tempF }))', '.answerLayer()'],
    replies: [ask('call-1', { city: 'SF' }), say(JSON.stringify({ city: 'SF', tempF: 72 }))],
    returns: 'reading',
    more: (agent, last) => {
      const revision = 'weather-1';
      return agent
        .outputSchema(WEATHER_ANSWER)
        .answerVerification(
          toolFieldVerification({
            task: 'weather',
            revision,
            source: { mode: 'tool', name: 'weather' },
            fields: [
              { key: 'city', kind: 'text' },
              { key: 'tempF', kind: 'measurement' },
            ],
            allowed: (id) => last.id !== undefined && (id === undefined || id === last.id),
            read: (occurrence) => (occurrence === last.id && last.reading ? { occurrence, revision, values: last.reading } : undefined),
          }),
        )
        .answerLayer();
    },
  },
  /* Nothing set but the answer layer. */
  none: {
    setup: ['.tool(weather)', '.answerLayer()'],
    replies: [ask('call-1', { city: 'SF' }), say('It is 72F in SF.')],
    returns: 'reading',
    more: (agent) => agent.answerLayer(),
  },
};

function build(id: StandRunId, ran: { n: number }) {
  const scenario = RUNS[id];
  const last: { id?: string; reading?: typeof READING } = {};
  const weather = defineTool({
    name: 'weather',
    description: 'Current weather for a city',
    inputSchema: SCHEMA as never,
    ...scenario.tool,
    execute: (_args: unknown, ctx: { toolCallId: string }) => {
      ran.n++;
      last.id = ctx.toolCallId;
      if (scenario.returns === 'empty') return [];
      if (scenario.returns === 'absent') return absent({ what: 'current weather for SF', checked: ['station SFO'], notChecked: ['station OAK'] });
      last.reading = READING;
      return READING;
    },
  });
  /* The same four other tools the How it works agents register: the ring around the model is the same ring. */
  const others = OTHER_TOOLS.map(({ name, description, key }) =>
    defineTool({
      name,
      description,
      inputSchema: { type: 'object', properties: { [key]: { type: 'string' } } },
      execute: () => {
        throw new Error(`${name} is never called in these runs`);
      },
    }),
  );
  const start = Agent.create({ provider: mock({ replies: scenario.replies as never }), model: 'mock', ...scenario.options });
  return scenario.more(others.reduce((agent, other) => agent.tool(other), start.tool(weather)), last).build();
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

interface RecordedEvent {
  readonly type: string;
  readonly payload: Record<string, unknown>;
}

const callText = (call: { readonly name: string; readonly args?: unknown }) => `${call.name}(${JSON.stringify(call.args ?? {})})`;
/** A message's words, or a tool request as `name(args)`. */
const wordsOf = (message: Message) => (message.toolCalls?.length ? message.toolCalls.map(callText).join(', ') : String(message.content ?? ''));

const fromOf = (role: string): LineFrom => {
  if (role === 'user') return 'person';
  if (role === 'assistant') return 'model';
  if (role === 'tool') return 'tool';
  fail(`a history entry with role ${role}`);
};

/** Where a state key the standing reads came from. */
const KEY_FROM: Readonly<Record<string, LineFrom>> = {
  coverageDeclared: 'tool-declaration',
  unsupportedValues: 'framework',
  pausedToolCallId: 'framework',
};

/**
 * The board: the conversation as the run committed it, the model's last words, and every other line a reason points
 * at or the answer checks wrote, each where its commit put it. Fails loudly when the log and the final state
 * disagree, so a change in the record's encoding cannot turn into a wrong page.
 */
function boardOf(
  log: readonly Bundle[],
  state: Record<string, unknown>,
  keys: readonly string[],
  validation: LineFrom | undefined,
  refused: string | undefined,
): StandLine[] {
  const out: StandLine[] = [];
  let length = 0;
  let answer: StandLine | undefined;
  const lastWrite = new Map<string, StandLine>();
  log.forEach((bundle, commit) => {
    for (const { path, verb } of bundle.trace ?? []) {
      const written = bundle.overwrite?.[path];
      const at = { key: path, stage: bundle.stageId, runtimeStageId: bundle.runtimeStageId, commit };
      if (path === 'llmLatestContent' && typeof written === 'string' && written) answer = { id: path, ...at, from: 'model', value: written };
      if (keys.includes(path)) lastWrite.set(path, { id: path, ...at, from: KEY_FROM[path] ?? 'framework', value: '' });
      if (path === 'answerValidation' && validation) lastWrite.set(path, { id: path, ...at, from: validation, value: '' });
      if (path !== 'history' || !Array.isArray(written)) continue;
      if (verb !== 'append' && verb !== 'set') fail(`history written with ${verb}`);
      const start = verb === 'append' ? length : 0;
      (written as Message[]).forEach((message, i) => {
        if (start + i < length) return;
        /* A refusal is filed in the tool's place, but the tool never ran: the framework wrote it. */
        const gated = message.role === 'tool' && refused !== undefined && (message as { toolCallId?: string }).toolCallId === refused;
        out.push({ id: `history[${start + i}]`, ...at, from: gated ? 'framework' : fromOf(message.role), value: wordsOf(message) });
      });
      length = start + written.length;
    }
  });
  const history = state.history as Message[];
  if (!Array.isArray(history) || history.length !== length) fail('the history in the final state differs from what the log wrote');
  history.forEach((message, i) => {
    if (out[i]?.value !== wordsOf(message)) fail(`history[${i}] differs from what its commit wrote`);
  });
  if (answer && answer.value !== state.llmLatestContent) fail('the last answer the log wrote is not the one the state holds');
  const extra: StandLine[] = [];
  for (const [key, line] of lastWrite) {
    const value = state[key];
    if (value === undefined || value === null) fail(`${key} is on the board but not in the final state`);
    if (Array.isArray(value)) value.forEach((item, i) => extra.push({ ...line, id: `${key}[${i}]`, value: plain(item) }));
    else extra.push({ ...line, value: typeof value === 'string' ? value : plain(value) });
  }
  return [...out, ...(answer ? [answer] : []), ...extra].sort((a, b) => a.commit - b.commit);
}

/* A call's occurrence hash changes from run to run and means nothing to a reader. */
const plain = (value: unknown) => JSON.stringify(value, (key, v: unknown) => (key === 'callOccurrenceKey' ? undefined : v));

function resolveWitness(witness: { kind: string; index?: number; key?: string; path: string }, board: readonly StandLine[]) {
  const pointer = witness.path.split('/').filter(Boolean);
  let id: string;
  if (witness.kind === 'history') id = `history[${witness.index}]`;
  else if (witness.kind === 'state' && board.some((line) => line.id === witness.key)) id = String(witness.key);
  else if (witness.kind === 'state') id = `${witness.key}[${pointer.shift()}]`;
  else fail(`a reason points at a ${witness.kind}`);
  if (!board.some((line) => line.id === id)) fail(`a reason points at ${id}, which is not on the board`);
  return { entry: id, path: witness.kind === 'state' ? `/${pointer.join('/')}` : witness.path };
}

const shown = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value));

/** What the gate did, from the one event the library files for it. */
function gateOf(id: StandRunId, events: readonly RecordedEvent[], history: readonly Message[]): (Gate & { callId: string }) | undefined {
  const TYPE: Partial<Record<StandRunId, string>> = {
    shape: 'agentfootprint.validation.args_invalid',
    rule: 'agentfootprint.permission.check',
    person: 'agentfootprint.checkin.request',
  };
  const type = TYPE[id];
  if (!type) return undefined;
  const found = events.filter((event) => event.type === type);
  if (found.length !== 1) fail(`${id}: ${found.length} ${type} events, not one`);
  const { payload } = found[0]!;
  const callId = String(payload.toolCallId);
  const request = history.find((m) => m.role === 'assistant' && m.toolCalls?.some((c) => (c as { id?: string }).id === callId));
  const call = request?.toolCalls?.find((c) => (c as { id?: string }).id === callId);
  if (!call) fail(`${id}: the gate's call is not in the history`);
  const answered = history.findIndex((m) => m.role === 'tool' && (m as { toolCallId?: string }).toolCallId === callId);
  const fields: [string, string][] =
    id === 'shape'
      ? [
          ...(payload.issues as { path: string; expected: string; got: string }[]).map((issue) => [issue.path, `expected ${issue.expected}, got ${issue.got}`] as [string, string]),
          ['enforced', shown(payload.enforced)],
        ]
      : id === 'rule'
        ? [
            ['result', shown(payload.result)],
            ['policyRuleId', shown(payload.policyRuleId)],
            ['rationale', shown(payload.rationale)],
          ]
        : [
            ['tool', shown((payload.request as { tool: string }).tool)],
            ['willDo', shown((payload.request as { evidence: { willDo: string } }).evidence.willDo)],
          ];
  return {
    callId,
    event: type,
    asked: callText(call),
    fields,
    ...(answered >= 0 ? { sentBack: wordsOf(history[answered]!) } : {}),
  };
}

/** The version of the library that ran, read from the installed package. */
function libraryVersion(): string {
  const require = createRequire(import.meta.url);
  const { version } = require('agentfootprint/package.json') as { version: string };
  return version;
}

async function recordOne(id: StandRunId): Promise<StandRun> {
  const ran = { n: 0 };
  const agent = build(id, ran);
  const recorder = recordRun(agent);
  /* names-and-numbers warns on the console when it flags a value: the page shows the record instead. */
  const warn = console.warn;
  console.warn = () => {};
  let outcome: unknown;
  try {
    outcome = await agent.run({ message: QUESTION });
  } finally {
    console.warn = warn;
  }
  const paused = isCheckInPause(outcome as never);
  /* What a saved file holds: plain JSON, read again with no agent around. Everything below reads only this. */
  const recording = JSON.parse(JSON.stringify(recorder.toRecording()));
  recorder.stop();
  await agent.shutdown?.();
  const later = assessAnswer(recording);
  const snapshot = recording.snapshot as { commitLog: Bundle[]; sharedState: Record<string, unknown> };
  const state = snapshot.sharedState;
  const events = recording.events as RecordedEvent[];
  const witnessKeys = later.reasons.flatMap(({ witness }) => witness.filter((w) => w.kind === 'state').map((w) => String((w as { key?: string }).key)));
  const report = state.answerValidation as
    | { mode: string; status: string; validatorId: string; checks: { id: string; path?: string; disposition: string; reason?: string }[] }
    | undefined;
  /* The app wrote its own check; the field checks are the library's, run for the app. */
  const validationFrom: LineFrom | undefined = report ? (report.validatorId === 'stand-verification' ? 'verifier' : 'app') : undefined;
  const history = state.history as Message[];
  const gate = gateOf(id, events, history);
  const board = boardOf(snapshot.commitLog, state, witnessKeys, validationFrom, gate?.callId);
  const ledgers = events.filter((event) => event.type === 'agentfootprint.integrity.disposition');
  if (ledgers.length !== 1) fail(`${id}: ${ledgers.length} disposition ledgers, not one`);
  const unsupported = state.unsupportedValues as { posture: string; values: { value: string }[] } | undefined;
  const answer = typeof state.llmLatestContent === 'string' && state.llmLatestContent ? state.llmLatestContent : undefined;
  if (paused && answer) fail(`${id}: a paused run has an answer`);
  if (!paused && typeof outcome !== 'string' && (typeof outcome !== 'object' || outcome === null)) fail(`${id}: the run returned ${String(outcome)}`);
  return {
    id,
    setup: RUNS[id].setup,
    calls: history.flatMap((m) => (m.role === 'assistant' ? (m.toolCalls ?? []).map(callText) : [])),
    toolRan: ran.n,
    ...(gate ? { gate: { event: gate.event, asked: gate.asked, fields: gate.fields, ...(gate.sentBack === undefined ? {} : { sentBack: gate.sentBack }) } } : {}),
    board,
    ...(answer ? { answer } : {}),
    ...(paused ? {} : { delivered: typeof outcome === 'string' ? outcome : JSON.stringify(outcome) }),
    paused,
    standing: later.standing,
    reasons: later.reasons.map(({ reason, witness }) => {
      const first = witness[0];
      if (!first) fail(`${id}: reason ${reason} has no witness`);
      return { reason, ...resolveWitness(first as never, board) };
    }),
    checks: later.checked.map(({ check, ran: done, of }) => ({ check, ran: done, of })),
    ...(unsupported ? { unsupported: { posture: unsupported.posture, values: unsupported.values.map((v) => v.value) } } : {}),
    ...(report
      ? {
          validation: {
            mode: report.mode,
            status: report.status,
            checks: report.checks.map(({ id: check, path, disposition, reason }) => ({ id: check, path: path ?? '', disposition, ...(reason ? { reason } : {}) })),
          },
        }
      : {}),
    ledger: (ledgers[0]!.payload.rows as LedgerRow[]).map(({ check, seam, checked, findings, notApplicable, unreachable }) => ({ check, seam, checked, findings, notApplicable, unreachable })),
    howSure: accountForAnswer(recording).rows.find((row) => row.id === 'how-sure')?.lines.map((line) => line.text) ?? [],
  };
}

export async function recordHowItStands(): Promise<StandData> {
  const runs = {} as Record<StandRunId, StandRun>;
  for (const id of STAND_RUN_IDS) runs[id] = await recordOne(id);
  return {
    recordedWith: `agentfootprint ${libraryVersion()}`,
    question: QUESTION,
    tools: ['weather', ...OTHER_TOOLS.map((tool) => tool.name)],
    runs,
  };
}
