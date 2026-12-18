/**
 * The data behind /how-it-works. It runs five small agents with a scripted mock
 * model against the library in this repository and keeps what the page shows:
 * the record entries in write order (the model's replies as the call stage
 * committed them among them), the stage that wrote each one, whether a line of the
 * tool's step was written before the tool ran or after it, every other key the
 * record writes that the page does not show as a line, what the model saw before
 * each call, the app's field plan and its decisions, the
 * standing with its reasons, what the caller got back and the answer account.
 *
 * Nothing on the page is typed by hand. `npm run gen:how-it-works` writes the
 * fixture, and `scripts/test/how-it-works.test.mts` runs this again and fails
 * when one value differs.
 */
import { createRequire } from 'node:module';
import { Agent, absent, defineTool, toolFieldVerification } from 'agentfootprint';
import { accountForAnswer, assessAnswer, recordRun } from 'agentfootprint/observe';
import { mock } from 'agentfootprint/providers';
import type { WriteEvent } from 'footprintjs';
import { answerFoldReads } from '../../../src/core/agent/honesty/answerFoldReads.js';
import {
  RUN_IDS,
  type EntryFrom,
  type FieldPlan,
  type HowItWorksData,
  type HowRun,
  type ModelCall,
  type RecordEntry,
  type RunId,
} from '../../components/home/how-it-works/types.ts';
import { SEARCH } from '../site-tools.mts';

export { RUN_IDS };
export const QUESTION = 'Weather in SF?';
/** Runs a–c: the scripted model says these words every time. Only the tool changes. */
export const ANSWER = 'It is sunny and 72F in SF.';

/** Runs d and e: the tool returns fields, and the app checks the answer's fields against them. */
const READING = { city: 'SF', tempF: 72 } as const;
const FIELD_ANSWER: Record<'d' | 'e', string> = {
  d: JSON.stringify(READING),
  e: JSON.stringify({ ...READING, tempF: 75 }),
};
const FIELDS = [
  { key: 'city', kind: 'text' },
  { key: 'tempF', kind: 'measurement' },
] as const;
/** The app's own check. Enforcement needs one beside the routed field checks. */
const APP_CHECK = { validator: 'weather-app', id: 'weather-app:city-asked' } as const;

const TOOL_RESULT: Record<RunId, HowRun['tool']> = {
  a: { kind: 'returned', text: 'SF: sunny, 72F' },
  b: { kind: 'threw', text: 'weather service down' },
  c: { kind: 'absent', text: 'checked station SFO; did not check station OAK' },
  d: { kind: 'returned', text: JSON.stringify(READING) },
  e: { kind: 'returned', text: JSON.stringify(READING) },
};

const fieldRun = (run: RunId): run is 'd' | 'e' => run === 'd' || run === 'e';

function fail(message: string): never {
  throw new Error(`how-it-works: ${message}`);
}

/** Long text is cut for the page. The record keeps all of it. */
const clip = (text: string, max = 120) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

function show(value: unknown): string {
  if (typeof value === 'string') return clip(value);
  if (Array.isArray(value)) return clip(value.map((v) => show(v)).join(', '));
  if (value && typeof value === 'object') {
    const call = value as { name?: unknown; args?: unknown; what?: unknown };
    if (typeof call.what === 'string') return clip(call.what);
    if (typeof call.name === 'string') return clip(`${call.name}(${JSON.stringify(call.args ?? {})})`);
    return clip(JSON.stringify(value));
  }
  return String(value);
}

/* Ids, hashes and links carry no meaning for a reader. */
const HIDDEN = new Set(['callOccurrenceKey', 'toolCallId', 'iteration', 'id', 'version']);

function fieldsOf(value: unknown, keep?: readonly string[]): readonly (readonly [string, string])[] {
  if (!value || typeof value !== 'object') return [['value', show(value)]];
  return Object.entries(value as Record<string, unknown>)
    .filter(([k]) => (keep ? keep.includes(k) : !HIDDEN.has(k)))
    .filter(([, v]) => v !== '' && !(Array.isArray(v) && v.length === 0))
    .map(([k, v]) => [k, show(v)] as const);
}

function fromOf(key: string, value: unknown): EntryFrom {
  if (key === 'coverageDeclared') return 'tool-declaration';
  if (key === 'history') {
    const role = (value as { role?: string }).role;
    if (role === 'user') return 'person';
    if (role === 'assistant') return 'model';
    if (role === 'tool') return 'tool';
    fail(`history entry with role ${String(role)}`);
  }
  return 'framework';
}

/**
 * The model's reply as the call stage commits it when the call ends: the tool calls it asked for, and its words. The
 * page shows every non-empty one as a line, from the model, at the call's own commit, so the header is not cut where
 * the model spoke. Whether the check reads them is the read list's to say, not this file's.
 */
const REPLY_KEYS = ['llmLatestToolCalls', 'llmLatestContent'] as const;
type ReplyKey = (typeof REPLY_KEYS)[number];
const isReplyKey = (path: string): path is ReplyKey => (REPLY_KEYS as readonly string[]).includes(path);

export interface Bundle {
  readonly stageId: string;
  readonly runtimeStageId: string;
  readonly overwrite?: Record<string, unknown>;
  readonly updates?: Record<string, unknown>;
  readonly trace?: readonly { readonly path: string; readonly verb: string }[];
}

interface Report {
  readonly mode: string;
  readonly status: string;
  readonly checks: readonly { id: string; path?: string; disposition: string; reason?: string }[];
}

/**
 * Walks the commit log once and names the commit behind each line the page
 * shows. Fails loudly if the log and the final state disagree, so a change in
 * the record's encoding cannot turn into a wrong page.
 */
function entriesOf(
  log: readonly Bundle[],
  state: Record<string, unknown>,
  readList: readonly string[],
  order: WriteOrder,
): RecordEntry[] {
  const lengths = new Map<string, number>();
  const out: RecordEntry[] = [];
  /* the reply keys folded commit by commit (set replaces, append adds), checked against the final state at the end */
  const replies = new Map<ReplyKey, unknown>();
  const at = (bundle: Bundle, commit: number) => ({
    stage: bundle.stageId,
    runtimeStageId: bundle.runtimeStageId,
    log: 'run' as const,
    commit,
  });
  log.forEach((bundle, commit) => {
    for (const { path, verb } of bundle.trace ?? []) {
      const written = bundle.overwrite?.[path];
      /* The plan's digest: written before the model runs, so a later step cannot swap the plan. */
      if (path === 'verificationPlanPin') {
        out.push({ id: path, key: path, ...at(bundle, commit), from: 'app', read: false, fields: [['digest', clip(String(written), 18)]] });
        continue;
      }
      if (isReplyKey(path)) {
        if (verb !== 'set' && verb !== 'append') fail(`${path} written with ${verb}`);
        const before = replies.get(path);
        if (verb === 'append' && !Array.isArray(before)) fail(`${path} appended to before it was set`);
        if (verb === 'append' && !Array.isArray(written)) fail(`${path} appended with a non-array`);
        const value = verb === 'append' ? [...(before as unknown[]), ...(written as unknown[])] : written;
        replies.set(path, value);
        const empty = value === '' || value === undefined || value === null || (Array.isArray(value) && value.length === 0);
        if (bundle.stageId !== 'call-llm' || empty) continue;
        if (path === 'llmLatestContent' && typeof value !== 'string') fail('the model’s words are not text');
        out.push({
          id: `${path}@${commit}`,
          key: path,
          ...at(bundle, commit),
          from: 'model',
          read: readList.includes(path),
          fields: path === 'llmLatestToolCalls' ? [['toolCalls', show(value)]] : [['content', show(value)]],
        });
        continue;
      }
      if (!readList.includes(path)) continue;
      if (path === 'answerValidation') {
        const report = written as Report;
        if (JSON.stringify(report) !== JSON.stringify(state[path])) fail('answerValidation changed after it was written');
        out.push({ id: path, key: path, ...at(bundle, commit), from: 'framework', read: true, fields: fieldsOf(report, ['mode', 'status', 'checked', 'failed', 'unreachable']) });
        report.checks.forEach((row, index) => {
          const app = row.id === APP_CHECK.id;
          if (!app && !FIELDS.some((field) => `/${field.key}` === row.path)) fail(`an unexpected check row ${row.id}`);
          out.push({
            id: `${path}.checks[${index}]`,
            key: path,
            ...at(bundle, commit),
            from: app ? 'app' : 'verifier',
            read: true,
            fields: fieldsOf(row, ['id', 'path', 'disposition', 'reason']),
          });
        });
        continue;
      }
      if (!Array.isArray(written)) continue;
      const before = lengths.get(path) ?? 0;
      const start = verb === 'append' ? before : 0;
      const end = start + written.length;
      if (verb !== 'append' && verb !== 'set') fail(`${path} written with ${verb}`);
      lengths.set(path, end);
      const final = state[path];
      if (!Array.isArray(final)) fail(`${path} is not an array at the end of the run`);
      for (let index = Math.max(start, before); index < end; index++) {
        const value = final[index];
        if (JSON.stringify(value) !== JSON.stringify(written[index - start])) {
          fail(`${path}[${index}] in the final state differs from what commit ${commit} wrote`);
        }
        const when = order.of(bundle.runtimeStageId, path, index, value);
        out.push({ id: `${path}[${index}]`, key: path, ...at(bundle, commit), from: fromOf(path, value), read: true, fields: fieldsOf(value), ...(when ? { order: when } : {}) });
      }
    }
  });
  for (const [key, length] of lengths) {
    if ((state[key] as unknown[]).length !== length) fail(`${key} has entries no commit wrote`);
  }
  for (const key of REPLY_KEYS) {
    if (JSON.stringify(replies.get(key)) !== JSON.stringify(state[key])) fail(`${key} folded from the log differs from the final state`);
  }
  return out;
}

/** The Final step's own log, where it has one. */
function finalLogOf(subflows: Record<string, { treeContext?: { history?: Bundle[] } }>): readonly Bundle[] {
  const finals = Object.keys(subflows).filter((key) => /^final#\d+$/.test(key));
  if (finals.length > 1) fail('more than one Final in one turn');
  return finals[0] ? subflows[finals[0]]?.treeContext?.history ?? [] : [];
}

/** A value that holds nothing: undefined, null, '', [] or {}. */
const isEmpty = (value: unknown) =>
  value === undefined ||
  value === null ||
  value === '' ||
  (Array.isArray(value) && value.length === 0) ||
  (typeof value === 'object' && !Array.isArray(value) && Object.keys(value as object).length === 0);

/** A row whose commit carries no value: the commit keeps net changes only, so the write left the value as it was. */
const UNCHANGED = Symbol('unchanged');

/**
 * What one trace row wrote, read from its own commit: a set or append from `overwrite`, a merge from `updates`, a
 * delete writes nothing. A commit keeps net changes only, so a row whose value it does not carry left the key as an
 * earlier commit wrote it: `UNCHANGED`, which adds nothing (that earlier write is counted on its own).
 */
function writtenValue(bundle: Bundle, path: string, verb: string): unknown {
  if (verb === 'delete') return undefined;
  const patch = verb === 'merge' ? bundle.updates : bundle.overwrite;
  let node: unknown = patch;
  for (const segment of path.split('\u001f')) {
    if (node === null || typeof node !== 'object' || !Object.hasOwn(node, segment)) {
      return UNCHANGED;
    }
    node = (node as Record<string, unknown>)[segment];
  }
  return node;
}

/**
 * Every key the record holds a value for (some commit in the run's log or Final's wrote it non-empty) that the page
 * does not show as a line and does not list as a value the check reads: what the header's footnote has to name. A key
 * only ever written empty (say `thinkingBlocks: []` when the model did not think) holds nothing, so the footnote does
 * not claim it. A key the check reads must be on the page one way or the other, or the run fails here: the page never
 * drops a read key silently.
 */
export function unshownKeys(
  log: readonly Bundle[],
  final: readonly Bundle[],
  entries: readonly Pick<RecordEntry, 'key'>[],
  flags: readonly (readonly [string, string])[],
  readList: readonly string[],
): string[] {
  const keyOf = (path: string) => path.split('\u001f')[0]!;
  const written = (bundles: readonly Bundle[]) => new Set(bundles.flatMap((b) => (b.trace ?? []).map((t) => keyOf(t.path))));
  const held = (bundles: readonly Bundle[]) =>
    bundles.flatMap((b) => (b.trace ?? []).filter((t) => {
        const value = writtenValue(b, t.path, t.verb);
        return value !== UNCHANGED && !isEmpty(value);
      }).map((t) => keyOf(t.path)));
  const shown = new Set([...entries.map((e) => e.key), ...flags.map(([key]) => key)]);
  for (const key of written(log)) if (readList.includes(key) && !shown.has(key)) fail(`the check reads ${key}, which the page does not show`);
  return [...new Set([...held(log), ...held(final)])].filter((key) => !shown.has(key)).sort();
}

/** Final's own log: one stage per field decision, each pointing at its row in the report. */
function verifierStepsOf(subflows: Record<string, { treeContext?: { history?: Bundle[] } }>): RecordEntry[] {
  const log = finalLogOf(subflows);
  return log.flatMap((bundle, commit) => {
    const decision = bundle.overwrite?.standVerifierDecision as
      | { slot: number; checkIndex: number | null }
      | undefined;
    if (!decision) return [];
    const stage = bundle.runtimeStageId.split('/').pop()?.split('#')[0] ?? '';
    return [
      {
        id: stage,
        key: 'standVerifierDecision',
        stage,
        runtimeStageId: bundle.runtimeStageId,
        log: 'final' as const,
        commit,
        from: 'framework' as const,
        read: false,
        fields: [
          ['slot', String(decision.slot)],
          ['checkIndex', String(decision.checkIndex)],
        ],
        ...(decision.checkIndex === null ? {} : { points: `answerValidation.checks[${decision.checkIndex}]` }),
      },
    ];
  });
}

interface RecordedEvent {
  readonly type: string;
  readonly payload: Record<string, unknown>;
  readonly meta?: { readonly runtimeStageId?: string };
}

function callsOf(events: readonly RecordedEvent[]): ModelCall[] {
  const calls: ModelCall[] = [];
  let messages: { source: string; text: string }[] = [];
  let activated = 0;
  for (const { type, payload } of events) {
    if (type === 'agentfootprint.context.evaluated') {
      messages = [];
      activated = Number(payload.activeCount ?? 0);
    }
    if (type === 'agentfootprint.context.injected' && payload.slot === 'messages') {
      messages.push({ source: String(payload.source), text: clip(String(payload.contentSummary ?? ''), 80) });
    }
    if (type === 'agentfootprint.stream.llm_start') {
      const tools = (payload.tools as { name: string }[] | undefined) ?? [];
      if (messages.length !== payload.messagesCount) fail('a call’s messages do not match its count');
      calls.push({
        iteration: Number(payload.iteration),
        instructionsChars: Number(payload.systemPromptChars ?? 0),
        messages,
        tools: tools.map((tool) => tool.name),
        activated,
      });
    }
  }
  return calls;
}

function resolveWitness(
  witness: { kind: string; index?: number; key?: string; path: string },
  entries: readonly RecordEntry[],
): { entry: string; path: string } {
  const pointer = witness.path.split('/').filter(Boolean);
  let id: string;
  if (witness.kind === 'history') id = `history[${witness.index}]`;
  else if (witness.kind === 'state' && entries.some((entry) => entry.id === witness.key)) id = String(witness.key);
  else if (witness.kind === 'state') id = `${witness.key}[${pointer.shift()}]`;
  else fail(`a reason points at a ${witness.kind}`);
  if (!entries.some((entry) => entry.id === id)) fail(`a reason points at ${id}, which is not on the page`);
  return { entry: id, path: witness.kind === 'state' ? `/${pointer.join('/')}` : witness.path };
}

const SEPARATOR = '\n\n---\n\n';

/**
 * When each line of a step was written, against the tool's own run. footprintjs fires `onWrite` live, before the step
 * commits, and the weather tool notes how many writes came before it started. A line of the step the tool ran in is
 * `before-tool` when the write that first held its value came before that moment, `after-tool` when it came after.
 * Nothing is guessed: a step the tool did not run in gets no order, and a line no write explains fails the run.
 */
class WriteOrder {
  private readonly writes: { readonly step: string; readonly key: string; readonly value: string }[] = [];
  private started: number | null = null;
  readonly recorder = {
    id: 'how-it-works-write-order',
    /* copied as JSON at once: the value may be changed in place before the step commits */
    onWrite: (event: WriteEvent) => this.writes.push({ step: event.runtimeStageId, key: event.key, value: JSON.stringify(event.value) }),
  };

  /** The tool has started: every write so far came before it. */
  toolStarts() {
    if (this.started !== null) fail('the tool ran twice in one run');
    this.started = this.writes.length;
  }

  /** The step the tool ran in: the writes on both sides of its start must belong to one step, or no step is named. */
  private get toolStep(): string | null {
    if (this.started === null) return null;
    const [before, after] = [this.writes[this.started - 1], this.writes[this.started]];
    return before && after && before.step === after.step ? before.step : null;
  }

  of(step: string, key: string, index: number, value: unknown): 'before-tool' | 'after-tool' | null {
    if (step !== this.toolStep) return null;
    const json = JSON.stringify(value);
    const first = this.writes.findIndex((w) => w.step === step && w.key === key && JSON.stringify((JSON.parse(w.value) as unknown[])[index]) === json);
    if (first < 0) fail(`no live write of ${step} holds ${key}[${index}]`);
    return first < this.started! ? 'before-tool' : 'after-tool';
  }
}

/** Every tool these agents register: weather, which the model calls, and search, which it never does. */
export const TOOLS = ['weather', SEARCH.name] as const;
const search = () =>
  defineTool({
    name: SEARCH.name,
    description: SEARCH.description,
    inputSchema: { type: 'object', properties: { [SEARCH.key]: { type: 'string' } } },
    execute: () => {
      throw new Error(`${SEARCH.name} is never called in these runs`);
    },
  });

function build(run: RunId, order: WriteOrder) {
  let issued: string | undefined;
  const tool = defineTool({
    name: 'weather',
    description: 'Current weather for a city',
    inputSchema: { type: 'object', properties: { city: { type: 'string' } } },
    execute: (_args, ctx) => {
      order.toolStarts();
      issued = ctx.toolCallId;
      if (run === 'a') return TOOL_RESULT.a.text;
      if (run === 'b') throw new Error(TOOL_RESULT.b.text);
      if (run === 'c') {
        return absent({ what: 'current weather for SF', checked: ['station SFO'], notChecked: ['station OAK'] });
      }
      return READING;
    },
  });
  const provider = mock({
    replies: [
      { toolCalls: [{ id: 'call-1', name: 'weather', args: { city: 'SF' } }] },
      { content: fieldRun(run) ? FIELD_ANSWER[run] : ANSWER },
    ],
  });
  const builder = Agent.create({ provider, model: 'mock' }).tool(tool).tool(search());
  if (!fieldRun(run)) return builder.answerLayer({ standingLine: true }).build();

  /* Declared before the model answers: which fields, what kind, and where the evidence is. */
  const revision = 'weather-1';
  const plan = toolFieldVerification({
    task: 'weather',
    revision,
    source: { mode: 'tool', name: 'weather' },
    fields: FIELDS.map((field) => ({ ...field })),
    allowed: (id) => issued !== undefined && (id === undefined || id === issued),
    read: (occurrence) => (occurrence === issued ? { occurrence, revision, values: READING } : undefined),
  });
  return builder
    .outputSchema({
      parse(value) {
        const { city, tempF } = value as { city?: unknown; tempF?: unknown };
        if (typeof city !== 'string' || typeof tempF !== 'number' || !Number.isFinite(tempF)) {
          throw new Error('Expected { city, tempF }.');
        }
        return { city, tempF };
      },
    })
    .answerVerification({
      ...plan,
      /* Enforcement comes from the app's own policy; the field checks alone only observe. */
      base: {
        id: APP_CHECK.validator,
        version: '1',
        mode: 'enforce',
        validate: (answer) => ({
          checks: [
            {
              id: APP_CHECK.id,
              path: '/city',
              disposition: (answer as { city?: string }).city === READING.city ? 'checked-pass' : 'checked-fail',
            },
          ],
        }),
      },
    })
    /* The standing line would change the bytes the answer checks judged, so the library refuses it here. */
    .answerLayer()
    .build();
}

function planOf(run: RunId, report: Report | undefined): FieldPlan | undefined {
  if (!fieldRun(run)) return undefined;
  if (!report) fail('a field run without its answer checks');
  const app = report.checks.find((row) => row.id === APP_CHECK.id);
  if (!app) fail('the app’s own check is missing from the report');
  return {
    mode: report.mode,
    appCheck: `${APP_CHECK.id}: ${app.disposition}`,
    fields: FIELDS.map(({ key, kind }) => {
      const row = report.checks.find((check) => check.path === `/${key}` && check.id !== APP_CHECK.id);
      if (!row) fail(`no decision for ${key}`);
      return {
        key,
        kind,
        algorithm: row.id.slice(row.id.indexOf(':') + 1),
        decision: row.disposition,
        reason: row.reason ?? '',
      };
    }),
  };
}

async function recordOne(run: RunId): Promise<HowRun> {
  const readList = answerFoldReads({
    tools: true,
    evidenceGate: false,
    answerValidation: fieldRun(run),
    inputs: false,
    toolMiddleware: false,
  });
  const order = new WriteOrder();
  const agent = build(run, order);
  const recorder = recordRun(agent);
  const unwatch = agent.attach(order.recorder);
  let delivered: string;
  let withheld = false;
  try {
    const result: unknown = await agent.run({ message: QUESTION });
    /* A typed answer comes back parsed; the page shows it as the JSON it is. */
    delivered = typeof result === 'string' ? result : JSON.stringify(result);
  } catch (error) {
    /* An enforced check that fails withholds the answer: the caller gets this instead. */
    if (!fieldRun(run)) throw error;
    delivered = (error as Error).message;
    withheld = true;
  }
  const live = await agent.assessment();
  /* What a saved file holds: plain JSON, read again with no agent around. */
  const recording = JSON.parse(JSON.stringify(recorder.toRecording()));
  recorder.stop();
  unwatch();
  await agent.shutdown?.();
  const later = assessAnswer(recording);
  const snapshot = recording.snapshot as {
    commitLog: Bundle[];
    sharedState: Record<string, unknown>;
    subflowResults?: Record<string, { treeContext?: { history?: Bundle[] } }>;
  };
  const events = recording.events as RecordedEvent[];
  const entries = [
    ...entriesOf(snapshot.commitLog, snapshot.sharedState, readList, order),
    ...verifierStepsOf(snapshot.subflowResults ?? {}),
  ];
  for (const entry of entries) {
    if (entry.points && !entries.some((other) => other.id === entry.points)) fail(`${entry.id} points nowhere`);
  }
  const flags = readList
    .filter((key) => key !== 'answerValidation')
    .filter((key) => key in snapshot.sharedState && !Array.isArray(snapshot.sharedState[key]))
    .map((key) => [key, JSON.stringify(snapshot.sharedState[key])] as const);
  const unshown = unshownKeys(snapshot.commitLog, finalLogOf(snapshot.subflowResults ?? {}), entries, flags, readList);

  const answerEvent = events.find(
    (e) => e.type === 'agentfootprint.stream.llm_end' && e.payload.toolCallCount === 0,
  );
  if (!answerEvent) fail('no final model answer in the recording');
  /* The model's words as call-llm committed them. With answer checks on, the stream holds them back. */
  const answerText = snapshot.sharedState.llmLatestContent;
  if (typeof answerText !== 'string' || !answerText) fail('no committed model answer');
  const heldBack = answerEvent.payload.contentWithheld === true;
  if (!heldBack && answerEvent.payload.content !== answerText) fail('the streamed answer differs from the committed one');
  const answerStage = [...snapshot.commitLog].reverse().find((b) => b.trace?.some((t) => t.path === 'llmLatestContent'))?.stageId;
  if (!answerStage) fail('no stage wrote the model answer');
  const [deliveredAnswer, standingLine] = delivered.split(SEPARATOR);
  if (!withheld && deliveredAnswer !== answerText) fail('the delivered answer is not the model’s answer');
  if (withheld && delivered.includes(answerText)) fail('a withheld answer reached the caller');

  return {
    id: run,
    tool: TOOL_RESULT[run],
    calls: callsOf(events),
    entries,
    flags,
    unshown,
    ...(fieldRun(run) ? { plan: planOf(run, snapshot.sharedState.answerValidation as Report | undefined) } : {}),
    answer: { text: answerText, stage: answerStage, heldBack },
    delivered,
    withheld,
    standingLine: withheld ? '' : standingLine ?? '',
    standing: later.standing,
    ...(later.support ? { support: later.support.kind } : {}),
    reasons: later.reasons.map(({ reason, witness }) => {
      const first = witness[0];
      if (!first) fail(`reason ${reason} has no witness`);
      return { reason, ...resolveWitness(first as never, entries) };
    }),
    checks: later.checked.map(({ check, ran, of }) => ({ check, ran, of })),
    liveStanding: live?.standing ?? null,
    account: accountForAnswer(recording).rows.map((row) => ({
      id: row.id,
      heading: row.heading.text,
      lines: row.lines.map((line) => ({
        text: line.text,
        source: line.source,
        status: line.status,
        item: line.item === true,
      })),
    })),
  };
}

/** The version of the library that ran, read from the installed package. */
function libraryVersion(): string {
  const require = createRequire(import.meta.url);
  const { version } = require('agentfootprint/package.json') as { version: string };
  return version;
}

export async function recordHowItWorks(): Promise<HowItWorksData> {
  const runs = {} as Record<RunId, HowRun>;
  for (const run of RUN_IDS) runs[run] = await recordOne(run);
  return { recordedWith: `agentfootprint ${libraryVersion()}`, question: QUESTION, runs };
}
